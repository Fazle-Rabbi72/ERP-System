import { zodResolver } from "@hookform/resolvers/zod";
import { Building2, FileCheck2, Languages, Scale, ShieldCheck, UserPlus } from "lucide-react";
import * as React from "react";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  type AuthUser,
  type EffectivePermissionsResponse,
  type TokenResponse,
  useAuthStore,
} from "@/features/auth/store";
import { ApiError, apiRequest } from "@/lib/api";
import { cn } from "@/lib/cn";

const loginSchema = z.object({
  tenant_code: z.string().trim().max(64).optional(),
  email: z.string().trim().email(),
  password: z.string().min(1),
  otp_code: z
    .string()
    .trim()
    .refine((val) => val === "" || /^\d{6}$/.test(val), { message: "otp" })
    .optional(),
});

const registerSchema = z.object({
  company_name: z.string().trim().min(2).max(255),
  tenant_code: z
    .string()
    .trim()
    .min(2)
    .max(64)
    .regex(/^[a-z0-9][a-z0-9-]*$/),
  full_name: z.string().trim().min(2).max(255),
  email: z.string().trim().email(),
  password: z.string().min(8).max(256),
});

type LoginFormValues = z.infer<typeof loginSchema>;
type RegisterFormValues = z.infer<typeof registerSchema>;

function slugifyCode(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
}

export function LoginPage(): React.JSX.Element {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);

  const [mode, setMode] = React.useState<"login" | "register">("login");
  const [serverError, setServerError] = React.useState<string | null>(null);
  const [codeManuallyEdited, setCodeManuallyEdited] = React.useState(false);

  const loginForm = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      tenant_code: "",
      email: "",
      password: "",
      otp_code: "",
    },
  });

  const regForm = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      company_name: "",
      tenant_code: "",
      full_name: "",
      email: "",
      password: "",
    },
  });

  const toggleLanguage = (): void => {
    void i18n.changeLanguage(i18n.language === "bn" ? "en" : "bn");
  };

  const finishAuthSession = async (tokens: TokenResponse): Promise<void> => {
    const [user, permRes] = await Promise.all([
      apiRequest<AuthUser>("/auth/me", { accessToken: tokens.access_token }),
      apiRequest<EffectivePermissionsResponse>("/rbac/me/permissions", {
        accessToken: tokens.access_token,
      }),
    ]);
    setSession(tokens, user, permRes.permissions);
    navigate("/", { replace: true });
  };

  const onLoginSubmit = async (values: LoginFormValues): Promise<void> => {
    setServerError(null);
    try {
      const payload: Record<string, string> = {
        email: values.email,
        password: values.password,
      };
      if (values.tenant_code) {
        payload.tenant_code = values.tenant_code;
      }
      if (values.otp_code) {
        payload.otp_code = values.otp_code;
      }

      const tokens = await apiRequest<TokenResponse>("/auth/login", {
        method: "POST",
        body: payload,
      });
      await finishAuthSession(tokens);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError("An unexpected error occurred.");
      }
    }
  };

  const onRegisterSubmit = async (values: RegisterFormValues): Promise<void> => {
    setServerError(null);
    try {
      const tokens = await apiRequest<TokenResponse>("/auth/register", {
        method: "POST",
        body: {
          company_name: values.company_name,
          tenant_code: values.tenant_code.toLowerCase(),
          full_name: values.full_name,
          email: values.email,
          password: values.password,
        },
      });
      await finishAuthSession(tokens);
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        setServerError(err.message);
      } else {
        setServerError("An unexpected error occurred.");
      }
    }
  };

  const switchMode = (nextMode: "login" | "register"): void => {
    setServerError(null);
    setMode(nextMode);
  };

  const { errors, isSubmitting } = loginForm.formState;
  const regErrors = regForm.formState.errors;
  const isRegSubmitting = regForm.formState.isSubmitting;

  return (
    <div className="grid min-h-screen lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      {/* Left Brand Panel — Explicit high-contrast dark slate-900 surface */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-slate-900 p-12 text-white lg:flex">
        <div className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-blue-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-96 w-96 rounded-full bg-indigo-500/20 blur-3xl" />

        <div className="relative flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-white ring-1 ring-white/20">
            <Building2 className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="leading-tight">
            <p className="text-lg font-semibold tracking-tight text-white">{t("app.name")}</p>
            <p className="text-xs text-slate-300">{t("app.vendor")}</p>
          </div>
        </div>

        <div className="relative max-w-md space-y-8">
          <h2 className="text-3xl font-semibold leading-tight tracking-tight text-white">
            {t("auth.brandHeadline")}
          </h2>
          <ul className="space-y-5">
            {[
              { icon: Scale, text: t("auth.feature1") },
              { icon: FileCheck2, text: t("auth.feature2") },
              { icon: ShieldCheck, text: t("auth.feature3") },
              { icon: UserPlus, text: t("auth.feature4") },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.text} className="flex items-start gap-3 text-sm text-slate-200">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white ring-1 ring-white/15">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="pt-1 leading-snug">{item.text}</span>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative text-xs text-slate-400">{t("app.vendor")}</p>
      </aside>

      {/* Right Form Panel */}
      <div className="flex flex-col bg-background px-4 py-8 sm:px-10">
        <div className="flex w-full items-center justify-between">
          <div className="flex items-center gap-2 text-primary lg:invisible">
            <Building2 className="h-5 w-5" aria-hidden="true" />
            <span className="text-base font-semibold tracking-tight">{t("app.name")}</span>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={toggleLanguage}
            aria-label={t("app.language")}
          >
            <Languages className="h-4 w-4" aria-hidden="true" />
            {i18n.language === "bn" ? "English" : "বাংলা"}
          </Button>
        </div>

        <main id="main-content" className="flex flex-1 items-center justify-center py-8">
          <div className="w-full max-w-md">
            {/* Sign In / Create Account Mode Switcher */}
            <div
              role="tablist"
              className="mb-6 grid grid-cols-2 rounded-lg border border-border bg-muted p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={mode === "login"}
                onClick={() => {
                  switchMode("login");
                }}
                className={cn(
                  "rounded-md py-2 text-sm font-medium transition-all",
                  mode === "login"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t("auth.signInTab")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === "register"}
                onClick={() => {
                  switchMode("register");
                }}
                className={cn(
                  "rounded-md py-2 text-sm font-medium transition-all",
                  mode === "register"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {t("auth.registerTab")}
              </button>
            </div>

            <div className="mb-5">
              <h1 className="text-2xl font-semibold tracking-tight">
                {mode === "login" ? t("auth.title") : t("auth.registerTitle")}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {mode === "login" ? t("auth.subtitle") : t("auth.registerSubtitle")}
              </p>
            </div>

            <Card>
              <CardContent className="p-6">
                {serverError ? (
                  <div
                    role="alert"
                    className="mb-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
                  >
                    {serverError}
                  </div>
                ) : null}

                {mode === "login" ? (
                  <form
                    onSubmit={loginForm.handleSubmit(onLoginSubmit)}
                    className="space-y-4"
                    noValidate
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="tenant_code">{t("auth.tenantCode")}</Label>
                      <Input
                        id="tenant_code"
                        autoComplete="organization"
                        placeholder={t("auth.tenantCodePlaceholder")}
                        {...loginForm.register("tenant_code")}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="email">{t("auth.email")}</Label>
                      <Input
                        id="email"
                        type="email"
                        autoComplete="email"
                        aria-invalid={Boolean(errors.email)}
                        placeholder={t("auth.emailPlaceholder")}
                        {...loginForm.register("email")}
                      />
                      {errors.email ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.email")}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="password">{t("auth.password")}</Label>
                      <Input
                        id="password"
                        type="password"
                        autoComplete="current-password"
                        aria-invalid={Boolean(errors.password)}
                        {...loginForm.register("password")}
                      />
                      {errors.password ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.password")}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="otp_code">{t("auth.otpCode")}</Label>
                      <Input
                        id="otp_code"
                        inputMode="numeric"
                        maxLength={6}
                        autoComplete="one-time-code"
                        aria-invalid={Boolean(errors.otp_code)}
                        placeholder={t("auth.otpPlaceholder")}
                        {...loginForm.register("otp_code")}
                      />
                      {errors.otp_code ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.otp")}
                        </p>
                      ) : null}
                    </div>

                    <Button type="submit" className="w-full" disabled={isSubmitting}>
                      {isSubmitting ? t("auth.signingIn") : t("auth.signIn")}
                    </Button>
                  </form>
                ) : (
                  <form
                    onSubmit={regForm.handleSubmit(onRegisterSubmit)}
                    className="space-y-4"
                    noValidate
                  >
                    <div className="space-y-1.5">
                      <Label htmlFor="reg_company_name">{t("auth.companyName")}</Label>
                      <Input
                        id="reg_company_name"
                        placeholder={t("auth.companyNamePlaceholder")}
                        {...regForm.register("company_name", {
                          onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
                            if (!codeManuallyEdited) {
                              regForm.setValue("tenant_code", slugifyCode(e.target.value));
                            }
                          },
                        })}
                      />
                      {regErrors.company_name ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.companyName")}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="reg_tenant_code">{t("auth.tenantCode")}</Label>
                      <Input
                        id="reg_tenant_code"
                        placeholder="e.g. rahim-traders"
                        {...regForm.register("tenant_code", {
                          onChange: () => {
                            setCodeManuallyEdited(true);
                          },
                        })}
                      />
                      <p className="text-[11px] text-muted-foreground">
                        {t("auth.tenantCodeHint")}
                      </p>
                      {regErrors.tenant_code ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.tenantCode")}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="reg_full_name">{t("auth.fullName")}</Label>
                      <Input
                        id="reg_full_name"
                        placeholder="e.g. Md. Rahim Uddin"
                        {...regForm.register("full_name")}
                      />
                      {regErrors.full_name ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.fullName")}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="reg_email">{t("auth.email")}</Label>
                      <Input
                        id="reg_email"
                        type="email"
                        autoComplete="email"
                        placeholder={t("auth.emailPlaceholder")}
                        {...regForm.register("email")}
                      />
                      {regErrors.email ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.email")}
                        </p>
                      ) : null}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="reg_password">{t("auth.password")}</Label>
                      <Input
                        id="reg_password"
                        type="password"
                        autoComplete="new-password"
                        placeholder={t("auth.passwordMinHint")}
                        {...regForm.register("password")}
                      />
                      {regErrors.password ? (
                        <p role="alert" className="text-xs text-destructive">
                          {t("auth.validation.passwordMin")}
                        </p>
                      ) : null}
                    </div>

                    <Button type="submit" className="w-full" disabled={isRegSubmitting}>
                      {isRegSubmitting ? t("auth.creatingAccount") : t("auth.createAccountBtn")}
                    </Button>
                  </form>
                )}
              </CardContent>
            </Card>
          </div>
        </main>

        <p className="text-center text-xs text-muted-foreground">{t("app.vendor")}</p>
      </div>
    </div>
  );
}
