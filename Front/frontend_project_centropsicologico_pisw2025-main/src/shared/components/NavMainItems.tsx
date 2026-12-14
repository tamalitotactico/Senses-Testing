import {
  SidebarGroup,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarGroupContent,
} from "@/components/ui/sidebar";

import type { NavMainItemsProps } from "../interfaces/ui/NavMainItemsProps";
import { Link, useLocation } from "react-router";
import { ExternalLink } from "lucide-react";

export const NavMainItems = ({ items }: NavMainItemsProps) => {
  const { pathname } = useLocation();

  const activeUrl = items
    .filter(
      (item) => pathname === item.url || pathname.startsWith(`${item.url}/`)
    )
    .sort((a, b) => b.url.length - a.url.length)[0]?.url;

  return (
    <SidebarGroup>
      <SidebarGroupContent className="flex flex-col gap-2">
        <SidebarMenu className="gap-1">
          {items.map((item) => {
            const isActive = activeUrl === item.url;
            return (
              <SidebarMenuItem key={item.title}>
                <SidebarMenuButton
                  asChild
                  isActive={isActive}
                  tooltip={item.title}
                  className="h-9 cursor-pointer rounded-lg text-white/85 transition hover:bg-white/10 hover:text-white data-[active=true]:bg-[#17455b] data-[active=true]:font-semibold data-[active=true]:text-white data-[active=true]:ring-1 data-[active=true]:ring-[#8ba64a]/50"
                >
                  <Link to={item.url}>
                    {item.icon && (
                      <item.icon
                        className={isActive ? "text-[#a0b964]" : "text-white/75"}
                      />
                    )}
                    <span>{item.title}</span>
                  </Link>
                </SidebarMenuButton>
                <SidebarMenuAction
                  asChild
                  showOnHover
                  className="top-2 text-white/65 hover:bg-white/15 hover:text-white peer-hover/menu-button:text-white/80 peer-data-[active=true]/menu-button:text-white/80"
                >
                  <Link
                    to={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Abrir ${item.title} en una nueva pestaña`}
                    title="Abrir en una nueva pestaña"
                  >
                    <ExternalLink className="size-3.5" />
                  </Link>
                </SidebarMenuAction>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
};
