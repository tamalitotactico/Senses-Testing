# Correcciones de David: pacientes, evaluaciones e historia clínica

Rama: `correciones-david`, creada desde `main`. Solo se modifica el frontend.
Los cambios de `correcciones-franks` siguen en su propia rama.

## Comportamiento implementado

- **BUG-ADS-011:** DNI del apoderado opcional o de ocho dígitos; teléfono opcional o de nueve dígitos. Los campos muestran errores antes de enviar. El DNI del apoderado no puede coincidir con el del paciente. Se conservan los ceros iniciales.
- **BUG-ADS-015:** DNI del paciente de exactamente ocho dígitos. Los controles de DNI limitan longitud y entrada numérica; el esquema también valida al guardar. El teléfono del paciente usa la misma regla nacional/internacional del backend.
- **BUG-GER-011:** se bloquean nombres repetidos de evaluaciones mediante consulta de todas las páginas del catálogo, incluidas inactivas. Al editar se excluye el ID propio. Se comparan nombres ignorando mayúsculas y espacios repetidos. Las pruebas Word y digitales se validan dentro de su evaluación. Una edición digital conserva su grupo de versiones y no se confunde con otra prueba. Si falla la consulta del catálogo no se continúa con la escritura.
- **BUG-GER-014:** vista previa y formulario del psicólogo comparten la preparación del orden. La identificación de historia clínica/DNI aparece una sola vez al comienzo, incluso si fue guardada en otra sección o subsección. Las preguntas mantienen sus IDs y su orden; los campos antiguos sin ID conservan las claves de respuestas usadas previamente. La preparación no modifica la plantilla recibida.
- **BUG-PSI-001:** desde **Mis pacientes → Ver historia clínica**, el psicólogo asignado puede editar las respuestas existentes o actualizar el archivo de una aplicación. También aplica a las secciones generales donde se presentan triaje y anamnesis. No depende de tener una cita abierta. Se actualiza la respuesta o aplicación seleccionada, sin crear una nueva aplicación ni cambiar el estado de la cita. Los demás roles conservan la lectura. El backend sigue verificando la propiedad del recurso.
- Los fallos al actualizar respuestas mantienen el formulario abierto. Las operaciones de la tarjeta no desmontan el formulario mediante el indicador global de carga.

## Pendiente necesario en backend: BUG-GER-011

La consulta previa del frontend mejora el flujo, pero no garantiza unicidad ante dos peticiones simultáneas o llamadas directas a la API. El defecto de duplicados no debe cerrarse completamente sin esta parte.

1. Validar nombres al crear y renombrar evaluaciones, y al crear pruebas individuales o en lote.
2. Aplicar una normalización acordada: extremos y espacios repetidos, mayúsculas/minúsculas y normalización Unicode. Definir explícitamente si las tildes se consideran distintas. El frontend conserva las tildes.
3. Alcance propuesto: evaluación única en todo el catálogo, incluidas inactivas; prueba única por evaluación. Confirmarlo con el responsable funcional.
4. Conservar las versiones de un mismo `testGroupId`. No impedir el historial legítimo de una prueba ni fusionar registros clínicos por nombre.
5. Rechazar duplicados dentro del mismo lote y contra registros persistidos. La garantía debe ser atómica mediante restricciones apropiadas o una estrategia transaccional que cubra concurrencia; un `findFirst` aislado no basta.
6. Responder `409` con un mensaje claro. En edición, excluir el registro propio. Revisar duplicados ya existentes antes de crear restricciones.
7. Verificar estas mismas reglas en los endpoints que publican nuevas versiones. No desactivar una prueba válida si la creación de su reemplazo falla.

No se modificó el backend ni se ejecutaron migraciones o escrituras sobre datos clínicos para esta entrega.

## Verificación automatizada y alcance

`npm run test:correcciones-david` prueba validaciones de pacientes, duplicados normalizados, paginación y fallos del catálogo, orden e identidad de campos antiguos, permisos de edición y contratos PUT de actualización de respuestas y archivos. Se ejecuta también la suite existente y `npm run build`.

Son pruebas automatizadas con llamadas HTTP simuladas. No sustituyen las pruebas funcionales autenticadas del equipo de QA.

Resultado de esta entrega: 11 pruebas específicas y 55 existentes aprobadas (66 en total), más compilación de producción. Las pruebas funcionales con cuentas y datos de prueba quedan para QA.

## Recorrido para QA

1. Crear y editar pacientes: DNI con letras, siete/nueve dígitos, pegado de texto y ceros iniciales. Apoderado vacío, válido, inválido e igual al paciente. No debe enviarse una solicitud inválida.
2. Crear una evaluación y repetir su nombre con mayúsculas/espacios. Buscar también un duplicado fuera de la primera página e inactivo. Editar conservando el nombre propio debe funcionar.
3. Agregar dos pruebas con el mismo nombre mediante Word, digital y combinación de ambas. Editar una prueba digital existente debe mantener la relación de versiones.
4. Comparar la vista previa y el formulario del psicólogo con historia/DNI después de la primera pregunta, en otra subsección y con una plantilla antigua. Abrir respuestas previamente guardadas y comprobar que ninguna respuesta cambie de pregunta.
5. Cerrar una cita de prueba. Entrar como el psicólogo asignado por **Mis pacientes → Ver historia clínica**. Editar una respuesta de triaje/anamnesis y otra prueba, guardar, recargar y comprobar persistencia. El número de aplicaciones y el estado de la cita deben mantenerse.
6. Actualizar un documento de una aplicación concreta. Comprobar que cambie únicamente esa aplicación. Cancelar el selector no debe modificar nada.
7. Simular un error de guardado: el formulario debe conservar lo escrito. Verificar que otro psicólogo no pueda editar la historia y que Gerencia conserve el acceso de lectura existente.
8. Probar concurrencia de nombres cuando se implemente la garantía de backend. Hasta entonces sigue siendo una limitación conocida.
