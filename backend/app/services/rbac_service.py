"""RBAC service: permission checks, role management, and tenant RBAC seeding."""

import uuid
from collections.abc import Sequence

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import Database
from app.core.exceptions import ConflictError, DomainValidationError, NotFoundError
from app.core.logging import get_logger
from app.core.permissions import BASELINE_PERMISSIONS, BASELINE_ROLES
from app.core.query import (
    FilterRule,
    PaginationParams,
    SortParams,
    build_filters,
    build_order_by,
)
from app.core.security import hash_password
from app.models.rbac import Permission, Role
from app.models.user import User
from app.repositories.rbac import PermissionRepository, RoleRepository
from app.repositories.user import UserRepository
from app.services.audit_service import record_audit

logger = get_logger(__name__)


async def seed_tenant_rbac(
    session: AsyncSession,
    tenant_id: uuid.UUID,
    *,
    actor_id: uuid.UUID | None = None,
) -> dict[str, Role]:
    """Idempotently ensure baseline permissions and system roles exist for a tenant."""
    perm_repo = PermissionRepository(session, tenant_id)
    role_repo = RoleRepository(session, tenant_id)

    perm_map: dict[str, Permission] = {}
    for pdef in BASELINE_PERMISSIONS:
        existing = await perm_repo.get_by_code(pdef.code)
        if existing is None:
            existing = await perm_repo.create(
                Permission(
                    tenant_id=tenant_id,
                    code=pdef.code,
                    module=pdef.module,
                    description=pdef.description,
                ),
                actor_id=actor_id,
            )
        perm_map[pdef.code] = existing

    role_map: dict[str, Role] = {}
    for rdef in BASELINE_ROLES:
        role = await role_repo.get_by_code(rdef.code)
        if role is None:
            role = await role_repo.create(
                Role(
                    tenant_id=tenant_id,
                    code=rdef.code,
                    name=rdef.name,
                    description=rdef.description,
                    is_system=True,
                ),
                actor_id=actor_id,
            )
        perm_ids = [perm_map[code].id for code in rdef.permissions if code in perm_map]
        await role_repo.attach_permissions(role.id, perm_ids, actor_id=actor_id)
        role_map[rdef.code] = role

    return role_map


class RbacService:
    """All RBAC business rules live here."""

    def __init__(self, database: Database) -> None:
        self._database = database

    async def get_user_permissions(self, tenant_id: uuid.UUID, user_id: uuid.UUID) -> set[str]:
        async with self._database.transaction(tenant_id) as session:
            return await RoleRepository(session, tenant_id).get_effective_permissions_for_user(
                user_id
            )

    async def user_has_permissions(
        self,
        tenant_id: uuid.UUID,
        user_id: uuid.UUID,
        required: Sequence[str],
    ) -> bool:
        if not required:
            return True
        effective = await self.get_user_permissions(tenant_id, user_id)
        return all(code in effective for code in required)

    async def list_roles(
        self,
        *,
        tenant_id: uuid.UUID,
        pagination: PaginationParams,
        sort: SortParams,
        search: str | None = None,
    ) -> tuple[list[Role], int]:
        order_by = build_order_by(
            sort,
            allowed={"code": Role.code, "name": Role.name, "created_at": Role.created_at},
            default=[Role.code.asc()],
        )
        filters = build_filters([FilterRule(column=Role.name, operator="ilike", value=search)])
        async with self._database.transaction(tenant_id) as session:
            return await RoleRepository(session, tenant_id).list_all(
                offset=pagination.offset,
                limit=pagination.limit,
                filters=filters,
                order_by=order_by,
            )

    async def list_permissions(
        self,
        *,
        tenant_id: uuid.UUID,
        pagination: PaginationParams,
        sort: SortParams,
        module: str | None = None,
    ) -> tuple[list[Permission], int]:
        order_by = build_order_by(
            sort,
            allowed={"code": Permission.code, "module": Permission.module},
            default=[Permission.module.asc(), Permission.code.asc()],
        )
        filters = build_filters([FilterRule(column=Permission.module, operator="eq", value=module)])
        async with self._database.transaction(tenant_id) as session:
            return await PermissionRepository(session, tenant_id).list_all(
                offset=pagination.offset,
                limit=pagination.limit,
                filters=filters,
                order_by=order_by,
            )

    async def create_role(
        self,
        *,
        tenant_id: uuid.UUID,
        actor_id: uuid.UUID,
        code: str,
        name: str,
        description: str,
        permission_codes: Sequence[str],
    ) -> Role:
        normalised_code = code.strip().lower()
        async with self._database.transaction(tenant_id) as session:
            role_repo = RoleRepository(session, tenant_id)
            perm_repo = PermissionRepository(session, tenant_id)

            if await role_repo.get_by_code(normalised_code) is not None:
                raise ConflictError("A role with this code already exists.")

            unique_codes = sorted(set(permission_codes))
            perms = await perm_repo.get_by_codes(unique_codes)
            found_codes = {p.code for p in perms}
            unknown = sorted(set(unique_codes) - found_codes)
            if unknown:
                raise DomainValidationError(
                    "One or more permission codes are unknown.",
                    details={"unknown_permissions": list(unknown)},
                )

            role = await role_repo.create(
                Role(
                    tenant_id=tenant_id,
                    code=normalised_code,
                    name=name.strip(),
                    description=description.strip(),
                    is_system=False,
                ),
                actor_id=actor_id,
            )
            await role_repo.attach_permissions(role.id, [p.id for p in perms], actor_id=actor_id)
            await record_audit(
                session,
                tenant_id=tenant_id,
                actor_id=actor_id,
                action="rbac.role.created",
                resource_type="role",
                resource_id=role.id,
                after_data={
                    "code": role.code,
                    "name": role.name,
                    "permissions": unique_codes,
                },
            )
        logger.info(
            "role_created", tenant_id=str(tenant_id), actor_id=str(actor_id), role=role.code
        )
        return role

    async def assign_role_to_user(
        self,
        *,
        tenant_id: uuid.UUID,
        actor_id: uuid.UUID,
        user_id: uuid.UUID,
        role_id: uuid.UUID,
    ) -> None:
        async with self._database.transaction(tenant_id) as session:
            user = await UserRepository(session, tenant_id).get_by_id(user_id)
            if user is None:
                raise NotFoundError("User not found.")
            role_repo = RoleRepository(session, tenant_id)
            role = await role_repo.get_by_id(role_id)
            if role is None:
                raise NotFoundError("Role not found.")
            await role_repo.assign_to_user(user_id, role_id, actor_id=actor_id)
            await record_audit(
                session,
                tenant_id=tenant_id,
                actor_id=actor_id,
                action="rbac.role.assigned",
                resource_type="user_role",
                resource_id=f"{user_id}:{role_id}",
                after_data={"user_id": user_id, "role_id": role_id, "role_code": role.code},
            )
        logger.info(
            "role_assigned",
            tenant_id=str(tenant_id),
            actor_id=str(actor_id),
            user_id=str(user_id),
            role_id=str(role_id),
        )

    async def revoke_role_from_user(
        self,
        *,
        tenant_id: uuid.UUID,
        actor_id: uuid.UUID,
        user_id: uuid.UUID,
        role_id: uuid.UUID,
    ) -> None:
        async with self._database.transaction(tenant_id) as session:
            revoked = await RoleRepository(session, tenant_id).revoke_from_user(
                user_id,
                role_id,
                actor_id=actor_id,
            )
            if not revoked:
                raise NotFoundError("Role assignment not found.")
            await record_audit(
                session,
                tenant_id=tenant_id,
                actor_id=actor_id,
                action="rbac.role.revoked",
                resource_type="user_role",
                resource_id=f"{user_id}:{role_id}",
                before_data={"user_id": user_id, "role_id": role_id},
            )
        logger.info(
            "role_revoked",
            tenant_id=str(tenant_id),
            actor_id=str(actor_id),
            user_id=str(user_id),
            role_id=str(role_id),
        )

    async def list_users_with_roles(
        self,
        *,
        tenant_id: uuid.UUID,
        pagination: PaginationParams,
        sort: SortParams,
        search: str | None = None,
    ) -> tuple[list[tuple[User, list[str]]], int]:
        order_by = build_order_by(
            sort,
            allowed={
                "email": User.email,
                "full_name": User.full_name,
                "created_at": User.created_at,
            },
            default=[User.created_at.desc()],
        )
        filters = build_filters([FilterRule(column=User.full_name, operator="ilike", value=search)])
        async with self._database.transaction(tenant_id) as session:
            users, total = await UserRepository(session, tenant_id).list_all(
                offset=pagination.offset,
                limit=pagination.limit,
                filters=filters,
                order_by=order_by,
            )
            role_map = await RoleRepository(session, tenant_id).get_role_codes_for_users(
                [u.id for u in users]
            )
            return [(u, role_map.get(u.id, [])) for u in users], total

    async def create_user_with_role(
        self,
        *,
        tenant_id: uuid.UUID,
        actor_id: uuid.UUID,
        full_name: str,
        email: str,
        password: str,
        role_code: str,
    ) -> tuple[User, list[str]]:
        cleaned_email = email.strip().lower()
        cleaned_role = role_code.strip().lower()
        async with self._database.transaction(tenant_id) as session:
            user_repo = UserRepository(session, tenant_id)
            role_repo = RoleRepository(session, tenant_id)
            if await user_repo.get_by_email(cleaned_email) is not None:
                raise ConflictError("A user with this email already exists in your company.")
            role = await role_repo.get_by_code(cleaned_role)
            if role is None:
                raise NotFoundError(f"Role '{cleaned_role}' not found.")

            created = await user_repo.create(
                User(
                    tenant_id=tenant_id,
                    email=cleaned_email,
                    full_name=full_name.strip(),
                    password_hash=hash_password(password),
                    is_active=True,
                ),
                actor_id=actor_id,
            )
            await role_repo.assign_to_user(created.id, role.id, actor_id=actor_id)
            await record_audit(
                session,
                tenant_id=tenant_id,
                actor_id=actor_id,
                action="rbac.user.created",
                resource_type="user",
                resource_id=created.id,
                after_data={
                    "email": created.email,
                    "full_name": created.full_name,
                    "role_code": role.code,
                },
            )
            return created, [role.code]
