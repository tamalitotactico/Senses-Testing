import { Button } from "@/components/ui/button";
import { useAuth } from "@/store/auth/auth.store";
import { Check, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { useSelectRoleAndLocationMutation } from "../hooks";

const rolesName: Record<string, string> = {
  ADMISSION: "Admisión",
  PSYCHOLOGIST: "Psicólogo",
  ADMIN: "Gerente",
  INTERNAL: "Interno",
  AUDITOR: "Auditor",
  CASHIER: "Caja y Registro",
  HR: "Recursos Humanos",
};

export const SelectRolePage = () => {
  const [selectedRole, setSelectedRole] = useState("");

  const user = useAuth((state) => state.user);
  const isAuthBootstrapped = useAuth((state) => state.isAuthBootstrapped);
  const clearAuth = useAuth((state) => state.clearAuth);

  const navigate = useNavigate();

  const selectAndLocation = useSelectRoleAndLocationMutation();

  const accessToken = useAuth((state) => state.accessToken);
  const roleSelected = useAuth((state) => state.roleSelected);

  const userRoles = useMemo(
    () =>
      (user?.roles ?? []).map((role) => ({
        id: String(role.role.id),
        name: rolesName[role.role.name] ?? role.role.name,
      })),
    [user?.roles]
  );

  useEffect(() => {
    if (accessToken && roleSelected) {
      navigate("/");
    }
    if (isAuthBootstrapped && !accessToken) {
      navigate("/auth", { replace: true });
    }
  }, [accessToken, navigate, roleSelected, isAuthBootstrapped]);

  useEffect(() => {
    if (!selectedRole && userRoles.length === 1) {
      setSelectedRole(userRoles[0].id);
    }
  }, [selectedRole, userRoles]);

  if (!isAuthBootstrapped) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#d8e0e7] border-t-[#8ba64a]" />
      </div>
    );
  }

  if (!user) {
    return null; // Will redirect via useEffect
  }

  const isFormComplete = Boolean(selectedRole);

  const handleEnter = () => {
    if (!isFormComplete) return;
    selectAndLocation.mutate(
      { roleId: selectedRole },
      {
        onSuccess: () => {
          navigate("/");
        },
      }
    );
  };

  const handleBackToLogin = async () => {
    try {
      clearAuth();
    } catch (error) {
      console.error("Logout fallo:", error);
    } finally {
      navigate("/auth");
    }
  };

  return (
    <div aria-labelledby="select-role-title">
      <h1
        id="select-role-title"
        className="senses-login-title text-3xl leading-tight sm:text-4xl"
      >
        Selecciona tu rol
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {user.firstName ? `Hola, ${user.firstName}. ` : ""}
        Elige el perfil con el que deseas ingresar a Senses.
      </p>

      <div className="mt-7 space-y-2.5" role="radiogroup" aria-label="Roles disponibles">
        {userRoles.length === 0 ? (
          <p
            className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-destructive"
            role="alert"
          >
            Tu usuario no tiene roles asignados. Contacta al administrador o cambia de usuario.
          </p>
        ) : (
          userRoles.map((role) => {
            const isSelected = selectedRole === role.id;
            return (
              <button
                key={role.id}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => setSelectedRole(role.id)}
                className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-4 py-3.5 text-left transition focus-visible:outline-2 focus-visible:outline-ring ${
                  isSelected
                    ? "border-[#8ba64a] bg-[#ebf0e3]/70 text-[#001e3a] shadow-xs"
                    : "border-border bg-white text-foreground hover:border-[#8ba64a]/60 hover:bg-accent/50"
                }`}
              >
                <span className="flex items-center gap-3">
                  <span
                    className={`grid size-9 place-items-center rounded-lg transition ${
                      isSelected
                        ? "bg-[#8ba64a] text-[#001e3a]"
                        : "bg-[#ebf0e3] text-[#496226]"
                    }`}
                  >
                    <ShieldCheck className="size-4" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-semibold">{role.name}</span>
                </span>
                <span
                  className={`grid size-5 place-items-center rounded-full border transition ${
                    isSelected
                      ? "border-[#8ba64a] bg-[#8ba64a] text-[#001e3a]"
                      : "border-[#a4b2bf] bg-white"
                  }`}
                  aria-hidden="true"
                >
                  {isSelected && <Check className="size-3.5 stroke-[2.5]" />}
                </span>
              </button>
            );
          })
        )}
      </div>

      {selectAndLocation.isError && (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-destructive"
        >
          No pudimos seleccionar el rol. Inténtalo de nuevo.
        </p>
      )}

      <div className="mt-7 space-y-3">
        <Button
          type="button"
          onClick={handleEnter}
          disabled={!isFormComplete || userRoles.length === 0 || selectAndLocation.isPending}
          className="senses-login-submit h-12 w-full cursor-pointer rounded-xl font-semibold disabled:cursor-not-allowed disabled:opacity-50"
        >
          {selectAndLocation.isPending ? "Ingresando…" : "Ingresar"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={handleBackToLogin}
          className="h-11 w-full cursor-pointer rounded-xl border-border bg-white text-foreground hover:bg-accent"
        >
          Cambiar usuario
        </Button>
      </div>
    </div>
  );
};
