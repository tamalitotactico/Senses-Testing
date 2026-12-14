import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { queryClient } from "@/lib/queryClient";
import { DataTable } from "@/shared/components/DataTable";
import { SiteHeader } from "@/shared/components/SiteHeader";
import type { EvaluationsPaginatedResponse } from "@/shared/interfaces/apiResponses/getAllEvaluationsPaginatedResponse";
import type { EvaluationsListSchema } from "@/shared/interfaces/tables/EvaluationsListSchema";
import type { ColumnDef } from "@tanstack/react-table";
import axios from "axios";
import { Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { getAllEvaluationsApi } from "../api/evaluationsApi";
import { ReorderSectionsModal } from "../components/ReorderSectionsModal";
import { useDeleteEvaluation } from "../hooks/useEvaluationsMutations";

export const EvaluationsList = () => {
  const navigate = useNavigate();
  const [isReorderModalOpen, setIsReorderModalOpen] = useState(false);
  const [evaluationToDelete, setEvaluationToDelete] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const deleteEvaluation = useDeleteEvaluation();

  const handleConfirmDelete = async () => {
    if (!evaluationToDelete || deleteEvaluation.isPending) return;

    try {
      await deleteEvaluation.mutateAsync(evaluationToDelete.id);
      toast.success("Evaluación eliminada correctamente");
      setEvaluationToDelete(null);
      setRefreshKey((prev) => prev + 1);
    } catch (error) {
      const message =
        axios.isAxiosError(error) &&
        typeof error.response?.data?.message === "string"
          ? error.response.data.message
          : "No se pudo eliminar la evaluación. Intente nuevamente.";
      toast.error(message, { duration: 6000 });
    }
  };

  const columns: ColumnDef<EvaluationsListSchema>[] = [
    {
      accessorKey: "name",
      header: "Evaluación",
      cell: ({ row }) => <div>{row.original.name}</div>,
    },
    {
      accessorKey: "testCount",
      header: "Cantidad de pruebas",
      cell: ({ row }) => <div>{row.original.testCount}</div>,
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
      accessorKey: "adminButton",
      header: "",
      cell: ({ row }) => (
        <div className="flex justify-end gap-2">
          <Button
            variant="outline"
            className="flex px-1.5 text-muted-foreground cursor-pointer"
            onClick={() => {
              navigate(`/evaluations/${row.original.id}`);
            }}
          >
            {row.original.adminButton}
          </Button>
          <Button
            variant="outline"
            size="icon"
            title="Eliminar evaluación"
            aria-label={`Eliminar evaluación ${row.original.name}`}
            disabled={deleteEvaluation.isPending}
            className="text-red-600 hover:text-red-700 hover:bg-red-50 border-red-200 cursor-pointer"
            onClick={() => {
              setEvaluationToDelete({
                id: row.original.id,
                name: row.original.name,
              });
            }}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  const fetchData = useCallback(async ({ pageIndex = 0, pageSize = 10 }) => {
    const page = pageIndex + 1;
    const take = pageSize;

    const dataResponse =
      await queryClient.fetchQuery<EvaluationsPaginatedResponse>({
        queryKey: ["evaluations", page, take, refreshKey],
        queryFn: () => getAllEvaluationsApi({ page, take }),
      });

    const data = dataResponse.evaluations.map((evaluation) => ({
      id: evaluation.id,
      name: evaluation.name,
      testCount: evaluation.testCount,
      status: evaluation.isActive,
      adminButton: "Administrar",
    }));

    return {
      data: data,
      pageCount: dataResponse.totalPages,
    };
  }, [refreshKey]);

  return (
    <>
      <SiteHeader title="Evaluaciones" />
      <div className="flex flex-1 flex-col">
        <div className="@container/main flex flex-1 flex-col gap-2">
          <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
            <DataTable
              key={refreshKey}
              fetchData={fetchData}
              optionalExtraButton={{
                optionalExtraButtonLabel: "Ordenar secciones",
                onClickOptionalExtraButton: () => {
                  setIsReorderModalOpen(true);
                },
              }}
              addItem={{
                addItemLabel: "Agregar nueva evaluación",
                onClickAddItem: () => {
                  navigate("/evaluations/create");
                },
              }}
              columns={columns}
            />
          </div>
        </div>
      </div>
      <ReorderSectionsModal
        isOpen={isReorderModalOpen}
        onClose={() => setIsReorderModalOpen(false)}
      />
      <Dialog
        open={!!evaluationToDelete}
        onOpenChange={(open) => {
          if (!open && !deleteEvaluation.isPending) {
            setEvaluationToDelete(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Eliminar evaluación</DialogTitle>
            <DialogDescription>
              ¿Estás seguro de que deseas eliminar permanentemente la evaluación{" "}
              <span className="font-semibold text-foreground">
                "{evaluationToDelete?.name}"
              </span>
              ? Esta acción no se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={deleteEvaluation.isPending}
              onClick={() => setEvaluationToDelete(null)}
              className="cursor-pointer"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteEvaluation.isPending}
              onClick={handleConfirmDelete}
              className="cursor-pointer"
            >
              {deleteEvaluation.isPending ? "Eliminando..." : "Eliminar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
};
