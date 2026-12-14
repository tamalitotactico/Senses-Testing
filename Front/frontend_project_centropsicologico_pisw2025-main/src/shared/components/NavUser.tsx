import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

import type { NavUserProps } from "../interfaces/ui/NavUserProps";
import { useLogoutMutation } from "@/features/auth/hooks";
import { LogOut } from "lucide-react";

function getInitials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "S";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const NavUser = ({ user }: NavUserProps) => {
  const { name, email, role } = user;

  const logout = useLogoutMutation();

  const handleLogout = () => {
    logout.mutate();
  };

  return (
    <SidebarMenu>
      <SidebarMenuItem className="space-y-3">
        <div className="flex items-center gap-3 rounded-xl bg-white/5 px-2.5 py-2.5 ring-1 ring-white/10">
          <div className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#8ba64a] text-xs font-bold text-[#001e3a]">
            {getInitials(name)}
          </div>
          <div className="grid min-w-0 flex-1 text-left leading-tight">
            <span className="truncate text-sm font-semibold text-white">
              {name || "Usuario"}
            </span>
            {role && (
              <span className="mt-0.5 w-fit rounded-md bg-[#8ba64a]/20 px-1.5 py-0.5 text-[11px] font-medium text-[#c9dba0]">
                {role}
              </span>
            )}
            <span className="mt-1 truncate text-xs text-white/65">{email}</span>
          </div>
        </div>
        <SidebarMenuButton
          onClick={handleLogout}
          size="default"
          className="h-9 cursor-pointer justify-center rounded-lg border border-white/15 bg-white/5 text-white/90 transition hover:border-red-400/40 hover:bg-red-500/20 hover:text-red-100"
        >
          <LogOut className="size-4" aria-hidden="true" />
          <span>Cerrar sesión</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  );
};
