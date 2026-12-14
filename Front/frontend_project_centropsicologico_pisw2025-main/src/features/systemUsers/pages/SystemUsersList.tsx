import { SiteHeader } from "@/shared/components/SiteHeader";
import { DataTable } from "@/shared/components/DataTable";
import type { SystemUsersListSchema } from "@/shared/interfaces/tables/SystemUsersListSchema";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Outlet, useNavigate } from "react-router";
import { queryClient } from "@/lib/queryClient";
import { getAllUsersPaginatedApi } from "../api/systemUsersApi";
import type { UsersPaginatedResponse } from "@/shared/interfaces/apiResponses/getAllUsersPaginatedResponse";
import { useAuth } from "@/store/auth/auth.store";

const rolesName = {
  ADMISSION: "Admisión",
  PSYCHOLOGIST: "Psicólogo",
  ADMIN: "Gerente",
  INTERNAL: "Interno",
  AUDITOR: "Auditor",
  CASHIER: "Caja y Registro",
  HR: "Recursos Humanos",
};

export const SystemUsersList = () => {
  const navigate = useNavigate();
  const canCreateUser = useAuth((state) => state.roleSelected) === "ADMIN";
  const columns: ColumnDef<SystemUsersListSchema>[] = [
    {
      accessorKey: "name",
      header: "Nombre",
      cell: ({ row }) => <div>{row.original.name}</div>,
    },
    {
      accessorKey: "role",
      header: "Rol",
      filterFn: "arrIncludesAll",
      cell: ({ row }) => (
        <div>
          {row.original.role.map((role) => (
            <Badge key={role} variant="outline" className="px-5 mr-1">
              {role}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      accessorKey: "locations",
      header: "Sede",
      cell: ({ row }) =>
        row.original.locations.length === 0 ? (
          <span className="text-muted-foreground">Sin sede</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {row.original.locations.map((location) => (
              <Badge key={location} variant="secondary">{location}</Badge>
            ))}
          </div>
        ),
    },
    {
      accessorKey: "status",
      header: "Estado",
      cell: ({ row }) => (
        <Badge
          variant="default"
          className={`flex gap-1 px-1.5 text-white [&_svg]:size-3 ${
            row.original.status ? "bg-senses-success" : "bg-senses-danger"
          }`}
        >
          {row.original.status ? "Activo" : "Inactivo"}
        </Badge>
      ),
    },
    {
      accessorKey: "attendanceRequired",
      header: "Registra asistencia",
      cell: ({ row }) => row.original.attendanceRequired === undefined ? "—" : row.original.attendanceRequired ? "Sí" : "No",
    },
    {
      accessorKey: "adminButton",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Button
            variant="outline"
            className="flex px-1.5 text-muted-foreground cursor-pointer"
            onClick={() => {
              navigate(`/user-information/${row.original.id}`);
            }}
          >
            {row.original.adminButton}
          </Button>
        </div>
      ),
    },
  ];

  const toRow = (user: UsersPaginatedResponse["users"][number]): SystemUsersListSchema => ({
    id: user.id,
    name: `${user.firstName} ${user.lastName}`,
    role: user.roles.map((role) => rolesName[role.role.name]),
    locations: user.locations ?? [],
    status: user.isActive,
    attendanceRequired: user.attendanceRequired,
    adminButton: "Administrar",
  });

  const fetchData = async ({ pageIndex = 0, pageSize = 10 }) => {
    const page = pageIndex + 1;
    const take = pageSize;

    const dataResponse = await queryClient.fetchQuery<UsersPaginatedResponse>({
      queryKey: ["users", page, take],
      queryFn: () => getAllUsersPaginatedApi({ page, take }),
    });

    const data = dataResponse.users.map(toRow);

    return {
      data: data,
      pageCount: dataResponse.totalPages,
    };
  };

  const fetchDataSearch = async ({
    pageIndex = 0,
    pageSize = 10,
    search = "",
  }) => {
    const page = pageIndex + 1;
    const take = pageSize;

    const dataResponse = await queryClient.fetchQuery<UsersPaginatedResponse>({
      queryKey: ["users", page, take],
      queryFn: () => getAllUsersPaginatedApi({ page, take, search }),
    });

    const data = dataResponse.users.map(toRow);

    return {
      data: data,
      pageCount: dataResponse.totalPages,
    };
  };

  return (
    <>
      <SiteHeader title="Usuarios del sistema" />
      <div className="flex flex-1 flex-col">
        <div className="@container/main flex flex-1 flex-col gap-2">
          <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
            <DataTable
              fetchData={fetchData}
              searchItem={{
                searchLabel: "Buscar por DNI",
                fetchDataSearch: fetchDataSearch,
              }}
              addItem={
                canCreateUser
                  ? {
                      addItemLabel: "Agregar nuevo usuario",
                      onClickAddItem: () => {
                        navigate("/create-user");
                      },
                    }
                  : undefined
              }
              filter={{
                filterLabel: "Filtrar por rol",
                filterLabelMobile: "Rol",
                filterOptions: Object.values(rolesName),
                filterColumn: "role",
              }}
              columns={columns}
            />
          </div>
        </div>
      </div>
      <Outlet />
    </>
  );
};
