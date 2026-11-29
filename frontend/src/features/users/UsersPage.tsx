import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Info, Plus } from "lucide-react";
import * as React from "react";
import { useTranslation } from "react-i18next";

import { EmptyState } from "@/components/states/EmptyState";
import { ErrorState } from "@/components/states/ErrorState";
import { TableSkeleton } from "@/components/states/TableSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useAuthStore } from "@/features/auth/store";
import { apiRequest, type PaginatedResponse } from "@/lib/api";

interface TenantUserItem {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  mfa_enabled: boolean;
  roles: string[];
  last_login_at: string | null;
  created_at: string;
}

interface RoleOption {
  id: string;
  code: string;
  name: string;
}

export function UsersPage(): React.JSX.Element {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const accessToken = useAuthStore((s) => s.accessToken);
  const permissions = useAuthStore((s) => s.permissions);

  const canWrite = permissions.includes("users.write");

  const [showForm, setShowForm] = React.useState(false);
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [roleCode, setRoleCode] = React.useState("viewer");
  const [formError, setFormError] = React.useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ["rbac", "users"],
    queryFn: ({ signal }) =>
      apiRequest<PaginatedResponse<TenantUserItem>>("/rbac/users?page=1&page_size=50", {
        accessToken,
        signal,
      }),
    enabled: Boolean(accessToken),
  });

  const rolesQuery = useQuery({
    queryKey: ["rbac", "roles", "select"],
    queryFn: ({ signal }) =>
      apiRequest<PaginatedResponse<RoleOption>>("/rbac/roles?page=1&page_size=50", {
        accessToken,
        signal,
      }),
    enabled: Boolean(accessToken) && canWrite,
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest<TenantUserItem>("/rbac/users", {
        method: "POST",
        accessToken,
        body: {
          full_name: fullName.trim(),
          email: email.trim(),
          password,
          role_code: roleCode,
        },
      }),
    onSuccess: () => {
      setFullName("");
      setEmail("");
      setPassword("");
      setRoleCode("viewer");
      setFormError(null);
      setShowForm(false);
      void queryClient.invalidateQueries({ queryKey: ["rbac", "users"] });
    },
    onError: (err: Error) => {
      setFormError(err.message);
    },
  });

  const handleSubmit = (e: React.FormEvent): void => {
    e.preventDefault();
    setFormError(null);
    createMutation.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{t("users.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("users.subtitle")}</p>
        </div>
        {canWrite ? (
          <Button
            size="sm"
            onClick={() => {
              setShowForm((v) => !v);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("users.newUser")}
          </Button>
        ) : null}
      </div>

      <div
        role="note"
        className="flex items-start gap-3 rounded-lg border border-primary/20 bg-primary/5 p-4 text-sm text-foreground"
      >
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
        <p className="text-muted-foreground">{t("users.howItWorks")}</p>
      </div>

      {showForm && canWrite ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("users.newUser")}</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor="usr-name">{t("auth.fullName")}</Label>
                <Input
                  id="usr-name"
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="usr-email">{t("auth.email")}</Label>
                <Input
                  id="usr-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="usr-pass">{t("auth.password")}</Label>
                <Input
                  id="usr-pass"
                  type="password"
                  required
                  minLength={8}
                  placeholder={t("auth.passwordMinHint")}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                  }}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="usr-role">{t("users.role")}</Label>
                <select
                  id="usr-role"
                  className="flex h-10 w-full rounded-md border border-input bg-card px-3 text-sm"
                  value={roleCode}
                  onChange={(e) => {
                    setRoleCode(e.target.value);
                  }}
                >
                  {(rolesQuery.data?.items ?? [
                    { id: "1", code: "tenant_admin", name: "Tenant Administrator" },
                    { id: "2", code: "auditor", name: "Auditor (Read-Only)" },
                    { id: "3", code: "viewer", name: "Viewer" },
                  ]).map((r) => (
                    <option key={r.id} value={r.code}>
                      {r.name} ({r.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-end gap-2 sm:col-span-2 lg:col-span-4">
                {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setShowForm(false);
                  }}
                >
                  {t("accounting.cancel")}
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  {t("users.saveUser")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("users.listTitle")}</CardTitle>
        </CardHeader>
        <CardContent>
          {usersQuery.isLoading ? (
            <TableSkeleton rows={4} columns={4} />
          ) : usersQuery.isError ? (
            <ErrorState
              title={t("users.loadError")}
              message={usersQuery.error.message}
              retryLabel={t("dashboard.retry")}
              onRetry={() => void usersQuery.refetch()}
            />
          ) : !usersQuery.data || usersQuery.data.items.length === 0 ? (
            <EmptyState title={t("users.emptyTitle")} description={t("users.emptyDesc")} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th>{t("auth.fullName")}</th>
                    <th>{t("auth.email")}</th>
                    <th>{t("users.role")}</th>
                    <th>{t("hr.status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {usersQuery.data.items.map((u) => (
                    <tr key={u.id}>
                      <td className="font-medium">{u.full_name}</td>
                      <td className="font-mono text-xs">{u.email}</td>
                      <td>
                        <div className="flex flex-wrap gap-1">
                          {u.roles.map((r) => (
                            <Badge key={r} variant={r === "tenant_admin" ? "default" : "secondary"}>
                              {r}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td>
                        <Badge variant={u.is_active ? "default" : "secondary"}>
                          {u.is_active ? t("hr.active") : t("hr.inactive")}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
