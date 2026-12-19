# BMC Plegados — Especificación integral de producto y sistema
**PRD + SRS + arquitectura + especificación de dominio + plan de validación**  
Versión 0.1 · 18 de diciembre de 2026 · Propuesta para revisión con planta  
Nombre provisional: BMC Plegados. No es una orden de fabricación ni una validación de seguridad industrial.

## 0. Decisiones ejecutivas

Construir un SaaS B2B multiempresa, configurable por metalúrgica, para perfiles de sección transversal constante obtenidos cortando y plegando chapa. El cliente define qué necesita; el sistema transforma esa definición en una geometría inequívoca, evalúa las restricciones conocidas, calcula material/cortes/pliegues, emite presupuesto, registra aprobación y prepara órdenes trazables de corte y plegado. Producción libera, fabrica, controla y entrega. La misma revisión de perfil alimenta todos los documentos; nunca se redibuja manualmente como paso obligatorio.

**Confirmado por el solicitante:** plataforma web para varias metalúrgicas; máquinas y reglas configurables por empresa; diseño desde plano, dibujo o descripción; selección de chapa/material/espesor/color según stock; cotización basada en área de chapa, cortes longitudinales de guillotina y pliegues; orden clara con contacto, destino, fechas y plazos. Formato mencionado: bobina de 1,22 m de ancho y longitud continua, limitada por existencias.

**Hipótesis por confirmar con planta:** se interpreta provisionalmente “244 metros” como 2,44 m (2440 mm), no como dato comprobado. Deben medirse por separado los largos útiles de corte, desbobinado y plegado. El demo usa 2440 mm y 1220 mm, ambos editables; no habilitar cotizaciones reales a partir de estos valores. Rollos de otros anchos, chapas planas y retazos son configurables. No asumir consumos, radios, capacidad de carga, tarifa, merma o número de cortes reales.

**Recomendación:** iniciar con un núcleo geométrico 2D sólido, vista 3D derivada, reglas determinísticas y autorización técnica. El MVP sí cierra el flujo completo pedido–producción–entrega; no pretende sustituir el CNC ni simular físicamente todas las maniobras de una plegadora. La IA propone, el usuario confirma, el motor calcula, el técnico libera.

## 1. Benchmark y posicionamiento

Investigación de sitios públicos de fabricantes y proveedores consultados el 18/12/2026. Las funciones aquí descritas son las anunciadas por cada proveedor; no se probaron cuentas de pago ni controles CNC ni se verificaron costos/licencias. No interpretar ausencia de evidencia como ausencia de función.

| Referencia | Capacidades publicadas relevantes | Lección para BMC |
|---|---|---|
| [Bendex](https://bendex.at/es/) / [Bendex AI](https://bendex.at/en/products/ai/) / [RAS Production](https://www.ras-online.de/en/software/bendex-professional/bendex-professionalproduction/) | Plantillas y dibujo libre, vistas, catálogo, cotización, dibujos, optimización, ERP/máquinas; lectura AI de documentos y validación | Competidor directo más completo. Un solo modelo desde boceto a entrega, evidencia por cota y aprobación |
| [Jorns J-Bend](https://www.jorns.swiss/en/machines/software/j-bend) | Dibujo en obra, proyectos, pedido PDF, trazabilidad, operación offline y exportación según máquina | Priorizar entrada móvil, documentos y adaptadores |
| [SuissePliage](https://suissepliage.ch/en/content/19-configurateur-de-pliage-de-tole-sur-mesure) | Catálogo de más de 20 perfiles, configuración, 3D, PDF y precio en CHF; revisión de casos especiales | Compra sin CAD, catálogo modular y ruta de excepción |
| [MEPRODIS](https://www.meprodis.com/en/flashing-configurator/) | Plantillas, dibujo libre/importación de croquis y ajustes de sección | UX sección transversal y confirmación |
| [OSH Cut](https://www.oshcut.com/online-metal-fabrication) | Importación CAD, análisis, modelos y patrón plano, nesting y precio | Verificación visual y costo compartido por aprovechamiento |
| [AutoPOL BendSim](https://autopol.com/bendsim) | Simulación, secuencia, herramientas, programas y reportes | Separar validación avanzada de CAM y no prometer equivalencia en MVP |
| [InstaQuote](https://formedideas.com/en/manufacturing-modules/bending/) | Cotización CAD con datos de máquina, tiempo y preparación | Motor comercial extensible |
| [Quick Flash](https://quickflash.app/flashing-designer) | Diseño de remates, perfiles reutilizables, PDF, longitudes y ángulos | Plantillas guardables y materiales de construcción |

**Diferenciación propuesta, no comprobada como exclusiva:** español nativo; adecuación a pequeños y medianos talleres regionales; onboarding simple de máquinas, bobinas y tarifa por operación; control de cara pintada; voz/texto como alternativa a CAD; portal de marca propia e integración BMC. Validar disposición a pagar y esfuerzo de configuración antes de fijar precios SaaS. Piloto en dos plantas con maquinaria distinta, entrevistas a comprador/vendedor/operario y comparación de cotizaciones históricas. Métricas: minutos de cotización, correcciones por dibujo, diferencia estimado/real, desperdicio, pedidos sin reproceso y plazo real; no afirmar mejoras sin línea base.

## 2. Alcance, roles y permisos

**MVP:** perfiles abiertos, rectos, sección constante en toda su longitud, pliegues discretos paralelos, tiras rectangulares, sin agujeros, soldaduras, embutido ni corte láser; perfiles L/U/Z/C/omega, remates, vierteaguas y personalizados; planos PDF/foto + propuesta IA cuando proveedor configurado, texto, edición numérica y manual; cotización, pedido, stock, corte, plegado, control, despacho, historial y PDFs. Los cierres, dobladillos de 180°, curvas no cilíndricas, secciones variables, piezas cónicas, cortes de extremos especiales y geometrías complejas se registran como solicitudes manuales sin cotización automática hasta implementar reglas certificadas. DXF lineal de sección como importación opcional, no confundir DXF de pieza desplegada con sección. No emitir programas CNC en MVP.

| Rol | Acciones autorizadas |
|---|---|
| Visitante/cliente | Catálogo público del taller, editar borrador propio, confirmar plano, pedir precio, aprobar versión, seguir sus pedidos, descargar documentos autorizados |
| Vendedor | Crear por cliente, gestionar consultas, tarifas visibles según rol, negociar dentro de límites, enviar/expirar presupuestos |
| Técnico | Revisar cotas, material, máquinas y herramientas; corregir con nueva revisión; aprobar fabricabilidad y plan de trabajo |
| Planificador | Asignar máquinas/lotes, reservar material, definir fecha, publicar órdenes técnicamente liberadas |
| Operario corte | Ver cola y plano de corte vigente, registrar consumo, cantidad, retazo e incidencias |
| Operario plegado | Ver órdenes técnicas vigentes, registrar cantidades, mediciones y no conformidades |
| Calidad/despacho | Inspección, rechazos, retrabajo, entrega parcial/total |
| Admin empresa | Usuarios, reglas, maquinaria, catálogo, stock, tarifarios, marca, horarios, workflows, auditoría |
| Admin plataforma | Alta/baja tenants, facturación SaaS futura, telemetría técnica; acceso a datos de cliente solo por soporte autorizado y auditado |

Permisos RBAC + alcance de tenant + pertenencia de objeto. Separar permisos quote:issue, price:override, engineering:release, production:dispatch, inventory:adjust. Un usuario puede pertenecer a varios tenants; contexto seleccionado se verifica en servidor. Clientes jamás ven costos internos/otros pedidos. Operario ve contacto/dirección sólo si su rol lo necesita; orden de corte muestra identificador de proyecto y contacto autorizado, entrega conserva datos completos. Roles combinables para talleres chicos.

## 3. Flujo end-to-end y estados

1. Tenant configura catálogo, bobinas, máquinas, herramientas compatibles, calibraciones, tarifas, reglas y usuarios. Asistente detecta campos imprescindibles sin publicar por defecto.
2. Cliente ingresa por URL de marca, proyecto nuevo o repetición; elige plantilla (L, U, Z, C, omega, remate) o dibuja/adjunta/describe. Puede incluir múltiples renglones de perfiles, cantidades y largos distintos.
3. Define sección, cotas, material, espesor, recubrimiento/color y cara vista; selecciona largo de cada pieza, cantidad, orientación, tolerancia solicitada; confirma perspectiva de corte transversal y las unidades.
4. Motor valida geometría y produce vista 2D acotada/3D extruida, desarrollo provisional y lista de problemas. Los campos extraídos por IA tienen procedencia y estado de confirmación. Contacto puede completarse en checkout/solicitud.
5. Selector de fabricación propone candidatos. Según reglas: presupuesto inmediato, estimación condicionada o revisión. El usuario puede corregir sin perder proyecto. Cotización se recalcula en servidor, muestra disponibilidad, vigencia y estimación de fecha.
6. Cotización versionada en PDF/enlace firmado; cliente ve croquis, dimensiones/material/largo/cantidad exactos y acepta esa versión, no meramente el precio. Aceptación revalida tarifa/vigencia según política y stock en transacción. Si cambian precio/diseño, se crea nueva oferta para aceptación; si stock falta, se informa y pasa a backorder/revisión según regla.
7. Pedido aprobado genera demanda; reserva lotes de bobina/chapa/retazo. Técnico debe liberar plano, secuencia, herramientas y capacidad usando datos de planta antes de que exista orden ejecutable. Planificador asigna fechas y agrupa lotes compatibles. Cambios post aprobación requieren revisión y cancelación/sustitución controlada; nunca mutar un PDF anterior.
8. Operario abre orden vigente por QR o cola, confirma material/lote y revisión, registra corte y medidas, remanentes y rechazos. Plegado recibe lote liberado por corte y plano de cada pieza; registra primera pieza, mediciones, cantidades, incidencias, reproceso.
9. Calidad verifica tolerancias, color/cara, acabado, largo y cantidad; liberación parcial posible; despacho embala, registra retiro/envío, dirección y recibido. Pedido finalizado conserva documentos, versiones y trazabilidad.
10. Usuario repite pedido desde copia de perfil con nueva tarifa, stock y validación. Reportes calculan costo/consumo reales vs cotizados, pedidos atrasados, capacidad y desperdicio.

**Entidades con estados independientes:**
- Perfil/solicitud: DRAFT → NEEDS_INPUT → READY_FOR_QUOTE → ARCHIVED; revisión inmutable al congelar.
- Quote: DRAFT → REVIEW_REQUIRED (si corresponde) → ISSUED → ACCEPTED/REJECTED/EXPIRED/SUPERSEDED. Sólo ISSUED vigente aceptable; aceptación idempotente.
- Orden comercial: PENDING_STOCK / PENDING_TECHNICAL → RELEASED → PLANNED → IN_PRODUCTION → PARTIAL_READY → READY → PARTIAL_DELIVERED → DELIVERED; HOLD o CANCELLED mediante transición autorizada.
- Operación: QUEUED → READY → IN_PROGRESS → DONE; BLOCKED/REWORK/CANCELLED según causa. Plegado no READY hasta corte y liberación técnica. Calidad no queda aprobada implícitamente por finalizar plegado.
- Reserva: HELD → CONSUMED/RELEASED/EXPIRED; stock no negativo. Entrega: DRAFT → DISPATCHED → CONFIRMED, con cantidad por línea.
- Cada transición guarda usuario, timestamp UTC, motivo, versión y correlation_id; interfaz en zona configurada (demo America/Montevideo). No permitir estado arbitrario vía PATCH.

## 4. Módulos configurables por tenant y planta

| Módulo | Configuración y comportamiento |
|---|---|
| Identidad | Nombre legal/comercial, logo, colores, idioma, moneda, zona, dominio/slug, contacto, formato de numeración |
| Catálogo de perfiles | Plantillas versionadas con tramo/ángulo/radio, cotas editables y límites, categorías, vistas, cara por defecto, disponibilidad |
| Materiales | Familia, grado, proveedor, espesor nominal/real permitido, color por código, revestimiento, cara A/B, orientación de veta, densidad opcional, acabado, disponibilidad |
| Stock | Bobina/chapa/retazo: ancho, largo útil o restante, lote, ubicación, estado, cantidad, calidad, costo; movimientos/recuentos y umbral |
| Guillotina/corte | Largo útil, ancho/espesor/material admisibles, alimentación, posibilidad de corte transversal, capacidad por tabla certificada, borde/recorte, tolerancias; política de corte simple vs compartido |
| Plegadora | ID, modelo, planta, largo útil, capacidad por fabricante y condiciones, carrera/altura/garganta según disponibilidad de datos, materiales, espesores, límites de herramientas, calendario, estado |
| Utillaje | Punzón y matriz, compatibilidad, condiciones de carga, geometría y abertura V, radios/ángulos, longitudes/segmentos, desgaste/calibración; no inferir datos ausentes |
| Reglas técnicas | Perfiles autorizados por máquina/material/espesor, parámetro de desarrollo, pestaña mínima, radios, ángulos, método/material/recubrimiento, validación de secuencia, severidad; versiones y vigencia |
| Aprovechamiento | Márgenes laterales, recorte de puntas, separación real, política retazo, agrupamiento por SKU/lote/orientación, objetivo optimización, posibilidad de corte compartido |
| Tarifario | Modo costo/venta, chapa por m² SKU, corte y plegado por unidad, tramos de largo y espesor, mínimo, merma/área facturable, opcionales y redondeo, moneda/vigencia |
| Comercial | Visibilidad desglose, umbral cotización automática, vigencia, descuentos, aprobación, impuestos parametrizables, envío, mínimos, anticipo opcional |
| Planificación | Turnos, capacidad declarada, mantenimiento, feriados, lead time, urgencias, secuencias de operación, reglas de entrega |
| Calidad | Tolerancias y medición por material/plantilla, primera pieza, cantidad a muestrear, rechazo/reproceso y fotos |
| Documentos | Logo, pie, campos y formato, idioma, QR, numeración por tipo, condiciones comerciales, sin borrar información técnica obligatoria |
| Integraciones | Correo, almacenamiento, IA, ERP, API/webhooks, BMC, adaptador CAD/CAM futuro; credenciales cifradas y nunca front-end |

Jerarquía de reglas: valores plataforma → tenant → planta → máquina/herramienta/SKU específico, con prioridad declarada y conflictos detectados; restricciones duras se intersectan (una regla comercial no invalida un límite técnico). Previsualizar resultado, validar consistencia, publicar versiones inmutables, vigencia [desde,hasta), reversión como nueva versión y auditoría. No usar JavaScript arbitrario de tenant: esquema declarativo tipado con operadores whitelist y mensajes. Simulador de regla con piezas reales y casos frontera. Una máquina deshabilitada no candidata.

## 5. Modelo geométrico canónico y editor

**Convención obligatoria:** mm, grados, sección XY, extrusión +Z; orden de recorrido explícito desde borde libre A a B, orientación inicial configurable, giro relativo con signo izquierdo (+)/derecho (-). Ángulo interior incluido entre alas en cada pliegue = 180° - abs(giro) para caso ordinario; producto muestra ambas convenciones sin confundir “ángulo de máquina”. Ej. giro -45° → interior 135°. Radio interior Ri, espesor t uniforme. Cotas de tramos pueden ser a tangencia, exteriores hasta arista teórica, interiores hasta arista teórica o total proyectado horizontal/vertical. Cada cota incluye tipo, referencias geométricas, valor y tolerancia. No sumar directamente cotas interiores, exteriores y tangenciales.

**Modelo interno:** cadena abierta de caras rectas + arcos de radio; polílinea de aristas virtuales es representación de entrada, no patrón plano. Resolver intersecciones/desplazamientos de líneas para normalizar las cotas hacia longitudes rectas entre tangencias. Para referencia de línea interior (Ri) o exterior (Ri+t), recortar en cada arista virtual distancia r*tan(abs(giro)/2) sobre sus dos lados; en pliegues alternos resolver por lado y referencia real, no aplicar corrección idéntica a una cota global. Validar longitud restante no negativa. Transformar arcos/rectas, offset de superficies y construir contorno cerrado de espesor; render 2D con caras y eje, 3D malla extruida respecto del largo. Tangentes y arcos conservan precisión; discretización sólo para display y colisión aproximada. Modelar capa neutra para desarrollo, no confundirla con centro del espesor.

Ejemplo de entrada orientada a tramos tangenciales, sin datos reales de planta:
```json
{
  "schemaVersion": 1, "unit": "mm", "startHeadingDeg": 0,
  "measurementMode": "tangent", "thicknessMm": 1,
  "segments": [{"id":"s1","lengthMm":50},{"id":"s2","lengthMm":100},{"id":"s3","lengthMm":50}],
  "bends": [{"id":"b1","turnDeg":90,"innerRadiusMm":1},{"id":"b2","turnDeg":90,"innerRadiusMm":1}],
  "lengthMm":2000,"quantity":10,"materialSkuId":"demo-galv-1",
  "visibleFace":"A","grainDirection":"lengthwise"
}
```
Guardar dimensiones originales y resueltas, versión de algoritmo y trazabilidad de cada componente; los radios/calibraciones de producción no se sustituyen silenciosamente. Cotas externas totales y múltiples restricciones pueden ser sub/sobre-determinadas; mostrar DOF/falta de dato o contradicción. MVP sólo resolver cotas de ala claramente referenciadas; totales como chequeo o entrada de plantilla con fórmula validada. No intentar solver CAD universal. Propuesta de cotas estándar de plantilla por taller; conversión debe preservar pieza física, no cambiar dimensiones por cambiar etiqueta.

**Editor:** escritorio con catálogo/material/lista de tramos a izquierda, lienzo 2D central con zoom/pan/grid/snap/selección, 3D y desarrollo en pestañas o panel, precio/validación a derecha. En móvil vista secuencial (diseño, material, largo, confirmar, cotizar), tabla numérica siempre accesible y botones táctiles. Plantillas con miniaturas propias; dibujo libre click/touch agrega tramo, dirección con snap de ángulo opcional, edición numérica exacta, inserta/elimina/invierte/mirror con confirmación cara A/B, undo/redo local, reset, duplicar, nombre, guardar/autosave y aviso conflictos de edición por version. Dimensiones siempre legibles, cotas sin superposición; fallback si WebGL no disponible. No medir pantalla/píxeles como verdad. Colores ilustrativos sujetos a muestra física. Exportar SVG/PDF 2D vectorial; DXF de desarrollo futuro con capas CUT/BEND y unidades explícitas, nunca fingir CNC.

**Validación geométrica:** longitud/espesor positivos y finitos, cantidades enteras, n segmentos y n-1 pliegues, giros no nulos (fusionar colineales sólo con confirmación), abs(giro)<180 para automático; radios válidos, cotas consistentes, arcos tangentes, segmento recto suficiente, no auto-intersección de material/offset, no contorno cerrado o espesor invertido. Redondear para pantalla, no romper comparación/tolerancia; epsilon geométrico configurable técnicamente (no tolerancia de fabricación). Límite configurable de segmentos y tamaños; con errores no emitir precio firme. Invariantes: espejo/inversión no cambian área ni número de pliegues ordinarios; 3D y plano comparten revisión/hash.

## 6. Desarrollo de la chapa

Base técnica: Autodesk documenta método lineal K y [fórmula de desarrollo](https://help.autodesk.com/cloudhelp/2023/ENU/Inventor-Help/files/GUID-7B2525E4-8191-46F2-8CC3-FF422114EAE5.htm) y [tablas de plegado](https://help.autodesk.com/cloudhelp/2022/ENU/Inventor-Help/files/GUID-27FD9757-5B40-4528-B361-D9BDFDB2EA4D.htm). WILA explica la relación entre [abertura de matriz, radio y fuerza](https://www.wilatooling.com/en-us/knowledge-innovation/knowledge-articles/v-opening/). Las calibraciones de planta prevalecen sobre estimaciones.

Para cada pliegue de giro absoluto β en radianes:
- BA = β × (Ri + K × t), longitud de arco de fibra neutra.
- OSSB = (Ri + t) × tan(β/2), retroceso exterior para geometría de dos alas ordinarias.
- BD = 2 × OSSB − BA, deducción para dos cotas exteriores referidas a la misma arista teórica.
- W_flat = suma de rectas entre tangencias + suma BA. Alternativa para cotas exteriores compatibles: suma de cotas virtuales menos las BD correspondientes, sólo con referencias consistentes.
- Posición centro geométrico de zona de pliegue sobre desarrollo = cursor + BA/2 tras tramo; documentar límites de zona. No confundir con posición real de tope de máquina.
- A_neta_m² = W_flat_mm × L_mm × Q / 1 000 000. Con sobrelargos o recortes: utilizar W_blank y L_blank distintos del nominal acabado. Peso informativo = área × espesor en m × densidad kg/m³ si hay dato.

Motor selecciona tabla calibrada por material, espesor, utillaje, método, radio, ángulo, máquina; interpolación sólo en rango validado, no extrapolación automática; si faltan datos, K provisional explícito sólo para estimación. Guardar método, fuente, versión, valores y precisión. No usar un K universal como norma. Calibración: técnico confecciona probetas autorizadas, registra medidas y factor/deducciones, verifica repetibilidad, firma y publica versión. Cambios no alteran pedidos congelados.

**Fixture numérico reproducible (demostración, no especificación de fabricación):** tramos tangenciales 50/100/50, dos giros +90°, t=1, Ri=1, K=0,40. BA cada uno = 2,1991148575 mm. W=204,398229715 mm. L=2000, Q=10 → área neta=4,0879645943 m². Mostrar 204,40 mm y 4,088 m², mantener precisión para cálculo. Para una L de alas exteriores 50/100, mismas variables: OSSB=2; BD=1,8008851425; W=148,1991148575 mm. Si t/Ri/K cambia, se recalcula con versión y aprobación. No usar largo 2000 como medida de sección. Pruebas analíticas para 30/45/90/135° y tramos mixtos en modo compatible.

## 7. Fabricabilidad y liberación de producción

Motor de screening por cada ruta de máquina+herramienta compatible. Respuestas PASS, REVIEW, BLOCK; códigos estables, descripción en lenguaje cliente, datos y corrección sugerida. PASS significa que las comprobaciones implementadas y configuradas pasan; no certifica fabricación segura ni sustituye instrucciones del fabricante u operario cualificado. En MVP, incluso una cotización automática necesita liberación humana antes de corte/plegado. No enviar parámetros a maquinaria automáticamente.

Reglas: longitud útil para corte y plegado; ancho útil disponible y blank; capacidad de material/espesor/ruta; mínimo de pestañas (según herramientas y material), radios y ángulos dentro de límites establecidos, orientación/veta/cara y marcas; recubrimiento compatible, stock, herramientas disponibles, capacidad y carga según tablas certificadas, longitud continua, interferencias con punzón/matriz/tope y pieza en trayectoria, necesidad de manipulación adicional y secuencia. No inventar algoritmo de tonaje para todo equipo. Cargas, límites y métodos validados por fabricante y técnico; no habilitar operación fuera de límites duros mediante override.
- Hard block: geometría inválida, excede ancho/largo en todas las rutas, incompatibilidad conocida, stock inválido para liberar, secuencia no posible confirmada.
- Review: falta tabla, herramienta, datos de carga, método no soportado, interferencia no evaluada, geometría compleja, cotas no confirmadas, fecha o stock inciertos, cambio de material, capa pintada problemática.
- Pass: ruta homologada para perfil/variantes dentro de rango y configuración completa; aún sujeta a aprobación de producción.

Si no cabe en largo, ofrecer solicitar piezas empalmadas sólo con autorización explícita y nueva definición; nunca dividir automáticamente el perfil. Asignar rutas por disponibilidad y política de costos; guardar razones por candidato y elegido. Si cambia máquina o herramienta, revalidar desarrollo, coste y revisión si afecta dimensiones. La representación de secuencia propuesta no significa simulación de colisiones certificada. Fase avanzada: adaptador CAD/CAM especializado y pruebas de planta antes de automatizar.

## 8. Stock y optimización de corte

Orientación base: longitud de pieza paralela a rollo; ancho de desarrollo transversal. Registrar bobina finita, remanente en mm, ancho y lote expandible; permitir chapa plana/retazo, bloquear rotación si veta/color u operación lo prohíben. Cada SKU combina material/grado, espesor, acabado/color y cara, con costos y fuentes.

Para primera versión, agrupar por SKU/lote compatible, longitud de blank y orientación. Usar plan unidimensional guillotina sobre ancho, First Fit Decreasing determinista con márgenes y separación configurable, luego búsqueda exacta opcional para instancias pequeñas. Objetivo configurable lexicográfico: demanda completa, menos metros de bobina, menos desperdicio y cortes, retazo útil. No afirmar óptimo global para heurística. Márgenes de corte y tolerancias se basan en equipo; guillotina no usa kerf de láser por defecto. Usable = ancho nominal − recortes izquierdo/derecho. n tiras cumplen sum(w_i)+g*(n-1) <= usable, más márgenes ya excluidos. Longitud consumida = suma de largos de panel y recortes de extremos. Cada panel identifica corte transversal si aplica, tiras posición mm, orden de trabajo y retazo. Chapa/retazos requieren largo disponible; inventario por unidad/lote, bloquear mezcla no autorizada.

**Ejemplo de fixture:** W=204,398 mm de arriba; ancho nominal 1220, margen 0, separación 0 (sólo matemática), paneles 2000 de largo. Cinco tiras caben (6 × W >1220), dos paneles completan 10. Consumo bruto 1,22×4=4,88 m², área útil 4,08796 m², remanente geométrico 0,79204 m², rendimiento 83,77%. Separar retazo recuperable vs merma destruida. Si se retira cada tira desde una arista existente y queda remanente, bajo ese método hay 5 cortes longitudinales/panel, total 10; si ambos bordes son utilizables y se completa ancho, n−1 puede bastar, salvo recortes. Cortes transversales y desbobinado contabilizados aparte para operaciones reales y sólo cobrados si la regla comercial lo establece. No inferir automáticamente que un perfil tiene dos cortes, ni que se juntan cortes físicamente imposibles.

Para MVP: cantidades enteras, ubicación por tira y lote, plan editable con revalidación (sin solapamiento, demanda correcta, límites), estado estimado vs reservado vs confirmado. Al aceptar, reservar transaccionalmente por cantidad/largo; liberar al expirar/cancelar, impedir doble reserva concurrente. Si plan de fabricación cambia, calcular delta, registrar aprobación si precio/diseño cambia. Contabilizar movimientos append-only: receipt, hold, unhold, issue, scrap, return, adjustment. Hacer recuentos físicos y reconciliar. Stock comercial puede mostrar disponible, escaso, a consultar sin revelar cantidades internas.

## 9. Motor de precios y presupuesto

Tres variables fundamentales:
P_base = A_facturable × Tarifa_m² + N_cortes_fact × Tarifa_corte + N_pliegues_fact × Tarifa_pliegue.
Cada tarifa por SKU/grupo, largo, espesor, tipo de operación y vigencia; posibilidad de tramos por volumen. No fijar cuatro variables obligatorias nuevas. Adicionales opcionales configurables: preparación mínima, embalaje, entrega, impuestos, descuento, margen cuando las tarifas son costo y no precio de venta. Definir modo explícito (cost-based vs selling-rate); no duplicar margen. Diferenciar markup = costo×(1+m) de margen bruto = costo/(1-m). Impuestos/moneda se configuran y revisan según jurisdicción; no suponer IVA ni tipo de cambio. Decimal exacto para dinero, redondeo política al renglón o final, registrar moneda y fuente/tipo si conversión. Tarifas reales cargadas por tenant.

- Área facturable: neta, neta×factor de merma, fracción de panel consumido o panel completo. El costo industrial material real puede diferir del área cobrada. Retazos: política de crédito valorado y recuperabilidad; no doble cobro o doble descuento.
- Cortes facturables: por tira/operación longitudinal, por longitud por tramos, corte compartido según plan, prep/corte transversal opcional. Guardar N físico vs N facturable y razón de diferencia.
- Pliegues facturables: cantidad de giros ordinarios × Q, o tabla por operación/longitud, dobladillo en fase posterior puede requerir varias pasadas. Separar número geométrico, operaciones de máquina estimadas y cobradas.
- Cada resultado incluye datos, regla aplicada, versión, desglose, advertencias, servidor como autoridad y fecha de caducidad. No permitir cliente enviar total autoritativo. Presupuesto de múltiples renglones puede compartir material/cortes si compatible; asignación de costos proporcional o política definida, evitar doble cargo.
- Precio estimado si geometría confirmada pero falta validación; precio firme automático sólo si perfil/ruta homologada, tarifa/stock/configuración vigente y regla comercial permite. Aceptación registra hash de revisión, tarifa, plan, contacto, condiciones y subtotal/impuesto/total. Anular o expirar con causa; reemisión con nueva numeración/revisión.

**Ejemplo ficticio UYU, no tarifa de BMC** (modo precio de venta, sin impuestos ni adicionales): A_neta 4,0879645943 m² × 1200 = 4905,5575; 10 cortes × 80 = 800; 20 pliegues × 100 = 2000; total redondeado 7705,56 UYU. Si política cobra área bruta de 4,88 m², material 5856 y total 8656 UYU. Mostrar claramente qué política está aplicada. Utilidad y desperdicio no se deducen del precio sin costos reales. El mismo perfil en Tenant B con otra tarifa y rollo genera resultado diferente sin cruzar datos.

## 10. Captura con documento e IA

Pipeline: archivo PDF/JPG/PNG/WebP (DXF lineal opcional) → validación MIME y tamaños/páginas, cuarentena/escaneo, extracción/vector/OCR si aplicable → propuesta IA estructurada → revisión humana frente al original → modelo paramétrico → cálculo determinístico. Texto/voz transcrita sigue mismo contrato. Prompt del proveedor trata documento como datos no confiables, no ejecuta instrucciones contenidas en el plano. No enviar otros tenants. No usar IA para precio, disponibilidad, seguridad, liberación ni dimensiones inventadas. No subir datos sensibles a proveedor sin configuración y consentimiento/política apropiada; retención definida; fallback manual siempre funciona.

Contrato de cada valor extraído: field_path, raw_text, value, unit, source_file_id, page, bounding_box normalizada o rango de texto, confidence (no garantía), status PROPOSED/CONFIRMED/REJECTED/UNKNOWN, reviewer, timestamp. Campos desconocidos null, no cero. El UI resalta cotas conflictivas, permite elegir interpretación de ángulo, cara interior/exterior, unidades, cantidad o longitud, exige confirmación de críticas. Fuente original inmutable con checksum. Ejemplo: “una U de 5×10×5 centímetros, dos metros, 10 unidades” → solicitar aclarar si cotas interiores/exteriores/tangenciales, material/espesor/color/radio y cara, proponer 50/100/50 mm y 2000 mm, nunca asumir radio. Si faltan datos, quote REVIEW/NEEDS_INPUT. Adjuntar orden original y mostrar vínculo en revisión, no depender de proveedor AI en runtime de cotización una vez perfil confirmado.

## 11. Pantallas, navegación y UX

Portal público tenant /t/:slug: home catálogo y CTA diseñar; /design/:id editor 2D/3D/desarrollo, /materials, /checkout contacto (nombre, empresa, teléfono, email, proyecto, dirección, localidad, referencia, retiro/envío, fecha deseada), /quotes/:token revisión/descarga/aprobación, /orders/:id seguimiento, historial y repetir. Guardar borradores y autosave; invitado recibe enlace seguro/expirable de acceso, cuenta opcional. Unidades visibles en cada campo; aceptar coma decimal según locale y normalizar; campos con error específico, teclado, foco, touch, contraste y navegación accesible.

Workspace tenant: dashboard (solicitudes, revisiones, fechas próximas, faltantes, atrasos), cotizaciones/pedidos (tabla, filtros y acciones reales, versiones), ingeniería (original+2D/3D+reglas+liberación), planificador (cola por centro/fecha/estado y dependencias), corte (layout, lista, material y acciones), plegado (sección y secuencia aprobada, acciones), calidad/despacho (mediciones/lotes/entregas), clientes, inventario, configuración (submódulos), reportes/auditoría. Responsive: tablet de planta con alto contraste y botones grandes, pantalla imprimible y QR; no exponer datos comerciales a operario sin permiso.

Estado de carga, vacío, error recuperable, desconexión, datos obsoletos o permisos denegados. Autosave local de borrador opcional con aviso no sincronizado; producción requiere servidor para acciones críticas. No usar controles inertes, datos falsos en producción o gráfica decorativa. Design system propio industrial: fondo claro, navy/grafito, acento azul técnico, verde/ámbar/rojo con iconos y texto; miniaturas generadas desde geometría real, no imágenes engañosas.

## 12. Documentos y órdenes

PDF generado servidor, vectorial, fecha/estado/revisión, numeración única por tenant/tipo, logo, unidades, páginas, checksum almacenado, QR a revisión vigente autenticada o token scoped. PDF aceptado inmutable. Documento anterior marcado superseded en sistema y QR alerta; no garantizar que papel viejo pueda revocarse físicamente. Plano acepta cotas completas, escalas indicativas (no medir dibujo), orientación, t, material/color, cara A, largo/Q, tolerancias, revisión y notas autorizadas.

**Presupuesto:** cliente/contacto/destino, fecha ingreso/emisión/vencimiento, entrega estimada vs comprometida, proyecto, perfil 2D acotado, 3D orientativa, renglones y total, moneda, impuestos/desglose según visibilidad, términos, versión de geometría y aceptación. No imprimir costos confidenciales al cliente.

**Orden de corte de ejemplo — DEMO NO LIBERADA (valores ficticios):**
- OC-DEMO-0001 R1, pedido P-DEMO-001, fecha ingreso 18/12/2026, fecha requerida 22/12/2026 (ejemplo, no compromiso), responsable técnico pendiente, prioridad normal.
- Cliente Ejemplo, contacto pendiente, teléfono pendiente, dirección entrega pendiente; datos completos sólo según rol.
- Galvanizada demo 1 mm, lote DEMO-01, bobina 1220 mm, orientación longitudinal, cara A; guillotina G-DEMO (no homologada).
- Perfil P-U R1, 10 blanks de ancho aproximado 204,398 mm × largo 2000 mm; tolerancias y largo de corte final pendientes de validación.
- Paneles 1–2, cinco tiras/panel, posiciones y recortes calculados por motor; remanente ancho aprox. 198,009 mm por panel sin margen en fixture. Adjuntar diagrama con posición y orden técnico aprobado.
- Registrar ID de lote, largo consumido, cortes reales longitudinal/transversal, cantidad conforme/rechazada, retazo y ubicación, inicio/fin, operario, motivo de desvío. No procesar una orden DEMO/no liberada.

**Orden de plegado:** OP-DEMO-0001, referencia OC, pedido, revisión, material/lote y cara, largo 2000 y Q10, sección con s1 50 / s2 100 / s3 50 mm *entre tangencias*, giros +90/+90, radios interiores ilustrativos 1 mm, desarrollo anterior, esquema numerado B1/B2 como identificadores geométricos (no secuencia de máquina), tabla separada de secuencia validada por técnico (paso, B-id, orientación, herramienta/ajuste según instructivo autorizado), primera pieza, tolerancias, mediciones, Q conforme y rechazo, firma y timestamps. Bloquear RELEASED si faltan valores críticos, herramienta, secuencia o aprobación técnica de ruta.

**Calidad y entrega:** QR, plano de control, medidas objetivo/tolerancia/real, lotes y cantidades, fotos, aprobación/rechazo, causa/tratamiento, packing list, nombre/teléfono/dirección, modalidad entrega, observaciones, fecha comprometida/real, recepción parcial/total. Cantidades reconciliadas: pedido = pendientes + entregadas + canceladas, sin fabricar/entregar de más salvo procedimiento explícito.

## 13. Arquitectura técnica recomendada

Modular monolith TypeScript inicialmente (menos latencia y complejidad que microservicios prematuros), monorepo con fronteras de dominio, API versionada REST/OpenAPI. Proponer Node LTS compatible, React/Next.js o Vite+React y Fastify (elegir una topología consistente; preferencia Next para portal + Fastify API), PostgreSQL para datos/transacciones, Prisma o Drizzle migraciones con revisión SQL, almacenamiento privado S3-compatible (MinIO local), worker para importación/IA/PDF y notificaciones con outbox persistente PostgreSQL, Redis sólo si justificado. SVG propio para 2D/CAD acotado, Three.js para 3D (extruir contorno de espesor real), PDF vectorial con renderer servidor o jsPDF validado. Zod/JSON Schema para contratos, Decimal para precio, Vitest, Playwright, Docker Compose local, CI. Elegir versiones estables compatibles tras verificar docs y lockfile. No depender de WebGL para cálculo. Evitar el editor CAD universal.

```
apps/
  web/      portal y backoffice responsive
  api/      auth, REST, políticas y casos de uso
  worker/   importaciones, IA, documentos, notificaciones
packages/
  contracts/    Zod, DTO, errores, versionado
  geometry/     solver de sección, contorno, desarrollo, tests
  fabrication/  reglas, candidatos, liberación
  nesting/      planes de corte y aprovechamiento
  pricing/      cálculo decimal y políticas
  domain/       estados, permisos, eventos, invariantes
  db/           schema, migrations, seeds
  ui/           componentes originales, 2D/3D
  documents/    PDFs y SVG a partir de snapshot
  integrations/ proveedores IA, correo, BMC, ERP
tests/ fixtures/ docs/ infra/
```
Flujo: browser → api → domain engines puros → PostgreSQL/stock transaction; worker con jobs idempotentes lee snapshots, escribe artifacts, outbox → correo/webhooks. Estado de cálculo usa hash canónico de inputs y versiones, jamás confianza en frontend. UI puede correr preview de motor compartido; server recomputa. Dominio sin dependencias del navegador ni de ORM. Contratos estrictos y pruebas golden.

**Integración BMC real:** revisé en GitHub privado, main, README y package.json de [liquid-cotizar-bmcuruguay-v2](https://github.com/matiasportugau-ui/liquid-cotizar-bmcuruguay-v2). README distingue iframe Shopify del Estudio 3D, fuente preview/ y copia public/, scripts/view.mjs, Node >=20 y agente voz separado. Dependencias declaradas incluyen Three.js, jsPDF, interactjs, @google/genai y ws. No se auditó implementación completa ni se ejecutó su build. Reutilización potencial: patrones de interacción 3D, cámara, controles, estilos propios autorizados, generación PDF y adaptador de voz tras auditoría de código/licencias. Mantener motor de chapa y plataforma multiempresa independientes del sketch/roof estimator. Repositorio nuevo recomendado; no modificar ni publicar el tema Shopify actual. Integración vía widget/iframe con políticas de origen y token breve, o link/REST. Adaptador BMC recibe proyecto/cliente/metadata autorizados y devuelve quote/order refs; nunca compartir secretos ni base directa. Consultar código y AGENTS.md antes de copiar; preservar fuente/copia y comandos existentes si se autoriza cambio. No asumir que repo incluye un motor de plegado.

## 14. Modelo de datos lógico

Todos IDs UUID/ULID, tenant_id obligatorio en entidades de negocio, claves compuestas tenant+id y FKs para impedir referencias cruzadas, created_at/updated_at UTC, soft delete sólo para maestros, versiones inmutables para hechos. Dimensiones decimal con escala documentada (motor trigonométrico float64 con tolerancia); dinero numeric, cantidades int; timezones IANA.

| Entidad | Campos centrales y relaciones |
|---|---|
| Tenant, Plant, User, Membership | slug/brand/locale/timezone/plant, rol y alcance |
| Customer, Contact, Project | dueño tenant, contacto, destino y preferencias |
| MaterialSKU, Supplier, StockLot | familia/grado/t/color/cara, ancho/largo, lot, ubicación, costo/currency |
| StockMovement, Reservation | lot, qty/largo, evento y referencia order/plan, expiración, idempotency |
| Machine, Tool, MachineTool | tipo, largo, límites/método, datos certificados, disponibilidad y compatibilidad |
| RuleSetVersion, BendCalibrationVersion | scope, priority, effective period, schema, approved_by, source |
| TemplateVersion, Profile, ProfileRevision | schema version, dimensions, bends, thickness/face, normalized snapshot, geometry hash |
| Attachment, ExtractionJob, ExtractionField | object key, sha256, status, source anchors, confirmed data |
| RFQ, RFQLine | project, profile_revision, SKU, length, qty, status |
| FabricationEvaluation | profile rev, candidates, codes, input/config hashes, outcome |
| TariffVersion, PricingPolicyVersion | effective, rates, margin mode, tax, optional policy |
| CutPlan, CutPanel, CutStrip | revisions, lot, width/length/margins, position, line, qty, physical operations, residuals |
| Quote, QuoteRevision, QuoteLine | references snapshots, price breakdown, status, expiry/currency |
| Acceptance | quote rev/hash, customer, acknowledged terms, timestamp, token hash |
| SalesOrder, OrderLine | quote acceptance, snapshot contact, quantity, priority and state |
| TechnicalRelease | profile, config, plan, tool/sequence, signed approver and timestamp |
| WorkOrder, Operation, ProductionRun | order line/cutplan, type/deps, machine, planned dates, quantities, incidents |
| QualityCheck, Nonconformity | targets/tolerance/measured, run, reviewer, disposition |
| Delivery, DeliveryLine | destination snapshot, quantities, date, proof |
| Document, AuditEvent, OutboxEvent | object key/hash, revision; actor/action/entity changes; delivery status |

Index tenant_id + status + dates; unique tenant+number/revision, unique accepted quote revision/order, idempotency tenant+operation+key, reserve conditional update/row locks and transaction. Quote/order documents point to immutable snapshots, master data changes not retroactive. RLS default deny plus service query scoping; no bypass for runtime roles. Jobs tenant-scoped; audit append-only with retention policy.

## 15. API and events

All requests authenticated except catalog published and scoped quote links. Tenant context bound to membership/slug; payload tenant_id not authority. UUID ownership checks independent of role. JSON errors {code,message,field,details,requestId}, 400/401/403/404/409/422/429 as appropriate; pagination cursor, filtering/indexes, request id. Use If-Match revision for concurrent drafts, Idempotency-Key for acceptance, reserves, state transitions and uploads. Mutations validated with DTO schemas.

| Endpoint | Behavior |
|---|---|
| GET /v1/public/:slug/catalog | tenant published material availability + templates |
| POST /v1/profiles; PUT /v1/profiles/:id/draft | create/update own draft with expected revision |
| POST /v1/profiles/:id/revisions | freeze confirmed profile |
| POST /v1/geometry/solve | normalize section, warnings, computed display geometry |
| POST /v1/attachments/init; POST /:id/complete | private upload and scan lifecycle |
| POST /v1/extractions; GET /v1/extractions/:id | async proposal; confirmation via draft changes |
| POST /v1/fabricability/evaluate | deterministic routes/status and rule versions |
| POST /v1/cut-plans/preview | grouping/packing, material and cuts breakdown |
| POST /v1/quotes/preview | derive from revisions and snapshots, not client total |
| POST /v1/quotes; POST /v1/quotes/:id/issue | persist and issue verified quote revision |
| POST /v1/quotes/:id/accept | idempotent accepted revision and stock tx creates order |
| POST /v1/orders/:id/technical-release | requires technical permissions/validated data |
| POST /v1/orders/:id/plan | assign operations, dependencies, reserve if needed |
| POST /v1/operations/:id/start; /complete; /hold | enforce transitions, versions and quantities |
| POST /v1/stock/receipts; /adjustments; /reservations | scoped movements/atomic stock |
| POST /v1/quality/checks; POST /v1/deliveries | measurement and quantities reconciled |
| GET /v1/documents/:id/download | verify access, short-lived URL or stream |
| /v1/admin/{machines,tools,materials,rules,tariffs,templates,users} | typed CRUD with publish/version routes |
| GET /v1/reports; GET /v1/audit | tenant scoped, sane limits |
| POST /v1/integrations/webhooks | configure signed deliveries and subscriptions |

Events: profile.revision_created, quote.issued/accepted/expired, order.created/released, stock.reserved/consumed/released, cut.completed, bend.completed, quality.failed/released, delivery.confirmed. Envelope {eventId,tenantId,type,version,occurredAt,entityId,correlationId,payload}; outbox atomic with business writes, at-least-once, consumer dedup, signature/timestamp/retry/backoff/dead-letter; don't expose private PII by default. Integration APIs use scoped keys/rotation and webhook allowlist/SSRF defense.

## 16. Seguridad, fiabilidad y operación

- Auth standard OIDC/local dev accounts with secure password hashing; session HttpOnly/Secure/SameSite, CSRF for cookie mutations, MFA admin recommended, rate limits, verified email/invite, short-lived single-purpose customer token hashed at rest, revoke, expiry. No token in public logs. Admin support explicit consent/audit.
- Authorization server-side tests for every resource, object store private and namespace tenant, signed URLs short TTL, no trusting URL or client tenant; RLS across tenants with connection context set transactionally. Negative test direct IDs, list/count/search, documents, jobs, websockets, exports.
- Validate upload size/pages/content type, malware scan or reject/quarantine if scanner unavailable in real deployment; sanitize SVG/DXF/PDF, sandbox parsers, no macros or remote fetching; AI keys server-side, prompt injection resistance, no secret/PII logs, no raw AI output execution.
- TLS, secrets manager, least privilege DB roles, dependency/secret scan, backups encrypted and tested restore; migrations transactional when possible and documented rollback. Separate environments and demo data; production startup checks prevent demo credentials/prices/calibrations.
- Observability: request correlation, structured logs, metrics (latency, error, jobs, failed rules, acceptance/reservation conflict), alerts on failed worker/backup, audit events, Sentry/OTel optional. Retention/delete/export process per privacy policy and local law; obtain legal review. Store only needed personal information.
- Proposed SLO initial: p95 solve/preview <500 ms server for <=20 bends and 1000 pieces grouped on benchmark hardware; editor local feedback <100 ms typical; p95 regular API <1 s outside jobs. Benchmark and tune rather than claim met. IA/PDF async with timeout/retry and visible progress. Responsive mobile/tablet. WCAG 2.2 AA target, keyboard, labels, explicit status. Degraded mode no fake prices/stock if API fails.
- Proposed RPO 24 h/RTO 4 h initially, validate based on operations; restore drill and runbook. Daily backup and point-in-time recovery if provider available. Webhook retry and dead-letter; no duplicates from worker retries; UTC storage and IANA display.

## 17. QA y criterios de aceptación

| ID | Given / When / Then |
|---|---|
| AC01 | Tenant A y B con mismos IDs lógicos y reglas distintas → solicitudes aisladas; intento ID de otro tenant no devuelve datos ni PDF |
| AC02 | Crear U tangencial fixture, t/R/K demo → W 204,398229715 mm ±1e-6 analítico; dos bandas y 3D correcta |
| AC03 | L exterior fixture → 148,1991148575 mm; cambiar modo de visualización conserva geometría |
| AC04 | Giro -45° → interior 135°; espejo/inversión conserva W y A, cara sigue regla explícita |
| AC05 | Cota negativa, NaN, autointersección, radios solapados, 180° no soportado → error específico, no precio firme |
| AC06 | Largo 2440 y límite demo 2440 → pasa ese chequeo únicamente; 2441 → bloquea esa máquina y evalúa otra; no dividir automático |
| AC07 | Faltan método/carga/herramienta o regla de mínimo → REVIEW, nunca PASS implícito |
| AC08 | Foto/texto ambiguo → null/UNKNOWN, evidencia, usuario confirma; no inventar cota ni tarifa |
| AC09 | Plan fixture → 2 paneles×5, 4,88 m² bruto, 10 cortes según política, sin solapamiento |
| AC10 | Política neta vs bruta ejemplo → 7705,56 vs 8656,00 UYU; decimal exacto, sin duplicar margen |
| AC11 | Ingresar tarifa nueva no cambia PDF/snapshot emitido; política de caducidad/recotización al aceptar |
| AC12 | Aceptación concurrente/repetida → un pedido; dos pedidos no reservan el mismo largo disponible |
| AC13 | Cliente acepta hash A, técnico modifica geometría B → nueva aprobación; no alterar revisión A |
| AC14 | Intentar iniciar corte sin aprobación técnica o stock → bloqueo; plegado antes de corte → bloqueo |
| AC15 | Corte real menor que plan/defecto → registrar diferencia y remanente, no inventar stock; requiere disposición |
| AC16 | Orden PDF con cotas/radios/pliegues numerados, revisión, material, largo/Q, fecha y acceso autorizado; QR alerta obsoleto |
| AC17 | Calidad rechaza 2/10 → sólo 8 conformes pueden entregarse; historial y retrabajo |
| AC18 | Usuario sin cost:read no recibe costo interno ni vía exportación; usuario de planta no accede otra planta |
| AC19 | Worker IA falla, app permite dibujo manual; PDF falla y reintenta sin duplicar orden |
| AC20 | Doble edición draft → 409 y resolución, undo/redo y autosave no dañan revisión congelada |
| AC21 | Flujo completo E2E cliente→pedido→liberación→corte→plegado→QA→entrega usando demo; mobile/tablet y desktop |
| AC22 | Reinicio contenedores conserva DB, archivos y jobs; restore probado; CI build lint types y tests verdes |
| AC23 | Orden impresa anterior a nueva revisión → interfaz bloquea inicio con revisión superseded; revalidar aprobaciones |
| AC24 | Catálogos y tarifas de demo no publicables en producción; se requiere onboarding firmado |

Tests unit/property (simetría, escala con unidad, invariantes), golden geometría/cotización, API integración DB real, concurrency, tenant isolation, Playwright, PDF text + render visual, fixtures de planta y UAT. Definir errores y tolerancias según tolerancias de medición reales, no fixture. Piloto: mínimo set de piezas planas/L/U/Z/C/omega, variados espesores/radios/ángulos y costos; firma de técnico y comparación de medidas plegadas con plano. Registrar desvíos, ajustar tabla, rerun. No liberar producción real hasta UAT/calibración/seguridad.

## 18. Roadmap y salida

Fase 0: entrevistas y relevamiento planta, 20–50 presupuestos históricos como objetivo de muestra, medir proceso, reglas, unidades y capacidades; confirmar 2440 y 1220, política corte y material. Entrega decision log y datasets anonimizados.
Fase 1: scaffolding, multiempresa, auth, configuración, dominio geométrico, editor y fixtures. Gate geometría y aislamiento.
Fase 2: inventario/corte/pricing, flujo cotización y aprobación, PDFs, variantes y reglas. Gate paridad taller, concurrencia, snapshots.
Fase 3: órdenes, planificación, operaciones, calidad, entrega y reportes; captura IA con revisión, texto, adjuntos; piloto end-to-end. Gate producción humana, backup/seguridad.
Fase 4: calibración real, accesibilidad/performance, despliegue staging, formación y go-live con aprobación de planta. Fase posterior: CNC/ERP, nesting multi-longitud, CAD avanzado, offline PWA real, integración Shopify y BMC tras validación. Estimación de tiempos se hace tras auditoría y equipo; no comprometer calendario ficticio.

**KPIs:** time-to-quote mediana/p95; % cotizaciones automáticas y conversión; % revisiones por ambigüedad; desviación material y costo; utilización bobina neta/bruta; first-pass yield; plazos cumplidos; número de incidentes por revisión obsoleta; uptime y error rate. Métricas por tenant sin publicar información comercial entre empresas.

## 19. Preguntas que sí deben resolverse antes de producción real
- ¿2,44 m es capacidad de la plegadora, guillotina, ambos? ¿Plegadora hidráulica de prensa, plegadora de viga, ambas? ¿Qué modelo y manual, herramientas y espesores/largos válidos?
- ¿Bobinas 1220 mm de ancho útil o nominal? ¿Cortan panel antes de tiras? ¿Qué máquina corta transversalmente, hay guillotina con topes? ¿Bordes utilizables, recorte, separación y mínimos de retazo?
- ¿Tarifa por corte longitudinal fijo, por metro, por longitud/espesor o por pasada? ¿Se cobran transversal, corte compartido o preparación? ¿Material por área neta o bruta/merma? ¿Tarifa por pliegue por pieza o tramos, qué excepciones? ¿Tarifas venta o costo, moneda y fiscalidad?
- ¿Cómo mide el cliente normalmente: cotas exteriores/interiores, radio, ángulo interior? ¿Qué cara pintada importa? ¿Qué radios/K/deducciones y tolerancias están calibrados por máquina y material?
- ¿Quién aprueba dibujos, cotización, stock, liberación y calidad? ¿Qué se hace con falta de stock o pedidos urgentes? ¿Quién asigna plazos? ¿Entrega/retira, señales/pago, PDF existente?
- ¿Qué integración requiere BMC (SSO, proyecto, cliente, UI, nomenclatura, Shopify)? ¿ERP/CNC y formatos? ¿Quién administra tenants y cuánto aislamiento contractual necesitan?
- ¿Qué tamaño de catálogo, usuarios, pedidos/día, retención, disponibilidad, país/moneda? ¿Quién tiene acceso a planos de clientes?

## 20. Resultado esperado y limitaciones

El documento define una propuesta implementable, no una app construida ni una certificación de máquinas. Nombre, stack, reglas adicionales, roles granulares, onboarding, política de revisión, SLOs y orden de fases son decisiones recomendadas no aprobadas aún. La investigación se apoya en documentación pública y una inspección parcial de BMC, no en pruebas comerciales de competidores. Los datos de demo, tarifas, radios, factores, plazos y límites se separan de producción; confirmar con planta y fabricante. El prompt complementario está diseñado para ejecutar el build real por etapas, con criterios de aceptación, sin introducir imitaciones visuales ni tocar un sitio/repositorio vivo sin autorización.
