import { Link } from "react-router";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { NavMainItems } from "./NavMainItems";
import { getNavMainItemsByRole } from "../utils/getNavMainItemsByRole";
import { NavUser } from "./NavUser";
import { useAuth } from "@/store/auth/auth.store";

const rolesName: Record<string, string> = {
  ADMISSION: "Admisión",
  PSYCHOLOGIST: "Psicólogo",
  ADMIN: "Gerente",
  INTERNAL: "Interno",
  AUDITOR: "Auditor",
  CASHIER: "Caja y Registro",
  HR: "Recursos Humanos",
};

export const AppSidebar = ({
  ...props
}: React.ComponentProps<typeof Sidebar>) => {
  const userStored = useAuth((state) => state.user);
  const roleSelected = useAuth((state) => state.roleSelected);

  const navMainItems = getNavMainItemsByRole(roleSelected!);

  const user = {
    name: `${userStored?.firstName ?? ""} ${userStored?.lastName ?? ""}`.trim(),
    email: userStored?.email ?? "",
    role: (roleSelected && rolesName[roleSelected]) || "",
  };

  return (
    <Sidebar collapsible="offcanvas" {...props}>
      <SidebarHeader className="border-b border-white/10 px-3 py-3">
        <SidebarMenu>
          <SidebarMenuItem>
            <Link
              to="/"
              className="flex items-center justify-center rounded-xl bg-[#fafbf8] px-3 py-2 shadow-xs transition hover:bg-white focus-visible:outline-2 focus-visible:outline-[#8ba64a]"
            >
              <img
                src="/senses-landing-logo.png"
                alt="Senses Psicólogos"
                className="h-9 w-auto object-contain"
                width={865}
                height={288}
              />
            </Link>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent className="px-1 py-2">
        <NavMainItems items={navMainItems} />
      </SidebarContent>
      <SidebarFooter className="border-t border-white/10 p-3">
        <NavUser user={user} />
      </SidebarFooter>
    </Sidebar>
  );
};
