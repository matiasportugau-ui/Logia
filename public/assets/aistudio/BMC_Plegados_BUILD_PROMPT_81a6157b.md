# BUILD PROMPT — BMC Plegados
## Instrucción maestra para Codex / agente de ingeniería autónomo

Actuá como principal software engineer, product designer industrial, arquitecto SaaS, especialista en geometría computacional, QA y DevOps. Construí una aplicación web real, end-to-end, llamada provisionalmente BMC Plegados. No te limites a redactar un plan, hacer una landing, generar mockups ni dejar botones ficticios. Entregá un proyecto ejecutable, persistente, testeado y documentado. Utilizá como fuente de requisitos el archivo adyacente BMC_Plegados_Especificacion_End_to_End.md (PRD/SRS versión 0.1). Si no está disponible, este prompt constituye el mínimo obligatorio; registrá cualquier decisión de detalle como supuesto y no simules conocimiento de la planta. Idioma de interfaz y documentación: español rioplatense, con infraestructura/código consistente en inglés.

### 1. Objetivo y restricciones no negociables

Producto SaaS B2B multi-tenant configurable por metalúrgica y planta. El cliente puede dibujar, usar plantilla, subir plano o describir perfil de chapa; define sección exacta, material, espesor, color/cara, largo y cantidad. El sistema obtiene modelo 2D acotado, 3D extruido y desarrollo plano, evalúa reglas de máquinas, obtiene plan de corte, calcula precio a partir de m² de chapa + cortes longitudinales + pliegues, emite cotización versionada que el cliente aprueba, crea pedido, reserva stock, permite liberación técnica, planifica y genera órdenes de corte y plegado, registra ejecución, calidad y entrega. El flujo no debe requerir redibujar los perfiles ni reingresar datos.
- No copiar interfaz, activos ni código de competidores. Implementar experiencia propia. Referencias de funcionalidad: Bendex (bendex.at/es), SuissePliage, Jorns J-Bend, OSH Cut y AutoPOL. No hacer scraping privado.
- No confundir ancho de bobina con largo de plegadora y medidas de sección con largo longitudinal. Datos mencionados 1220 mm bobina y 2440 mm capacidad supuesto (usuario dijo “244 metros”, requiere confirmar). Sólo DEMO; admin configura valores reales por máquina. No asumir rollo infinito.
- No programar ni controlar maquinaria en vivo; no generar CNC ejecutable. El screening no certifica fabricabilidad. Tarifa, K, radio, fuerza, límites, herramientas y tolerancias reales requieren aprobación y calibración de técnico/fabricante. Incluso PASS requiere liberación técnica en MVP.
- No inventar datos reales ni secretos. Datos ficticios visiblemente DEMO, no publicables. En ausencia de calibración/tabla de cargas/ruta aprobada, REVIEW; nunca aprobar de manera predeterminada.
- No modificar repositorios o servicios vivos sin autorización; no hacer shopify theme push, deploy de producción, pagos reales, enviar mails externos ni publicar desde la cuenta sin permiso. Desplegar local/staging sólo en entorno autorizado. No ocultar errores ni declarar éxito con tests no ejecutados.

### 2. Inicio y contrato de ejecución

1. Inspeccioná cwd, git status, AGENTS.md (root, ancestros y dirs tocados), herramientas, runtime, dependencias, permisos. Si repo existente, preservá cambios no tuyos. Si no hay proyecto, inicializá repo nuevo local, sin tocar producción. Documentá ADRs, alcance y backlog.
2. Revisá PRD y los requisitos de abajo. Identificá bloqueantes genuinos. Con datos industriales faltantes usá configuración DEMO y REVIEW, no frenes construcción. Preguntá sólo si una decisión irreversible exige autorización.
3. Creá plan en docs/BUILD_PLAN.md con fases, entregables, tests y dependencias. docs/DECISIONS.md separa confirmados/supuestos/pendientes. docs/TRACEABILITY.md vincula requisitos AC01–AC24 a tests y resultados. Trabajá incremental, ejecutá pruebas por fase y actualizá plan. Si hay soporte multiagente y autorización para delegar, asigná áreas independientes (geometry/fabrication, inventory/pricing, UI, API/security, QA), con contratos compartidos y sin pisar archivos; integrá y revisá personalmente.
4. Entregá artefactos completos. Si una dependencia externa falta, mantené fallback explícito (IA manual, email outbox local) con adapter y estado no configurado; no simular conexión exitosa ni afirmar features no realizadas. Documentá comandos y logs reales.

### 3. Stack recomendado y layout

Monorepo pnpm workspaces TypeScript strict, Node LTS. apps/web Next.js React (portal y panel), apps/api Fastify REST /v1 OpenAPI; apps/worker (jobs de PDF, import, IA, email outbox), PostgreSQL y migraciones Drizzle o Prisma (elegí uno), almacenamiento S3-compatible/MinIO local. PostgreSQL outbox y job queue persistente o equivalente con locks/retry. React UI original, SVG de precisión para sección y cotas, Three.js para 3D, Zod para DTO, decimal para dinero, Vitest y Playwright. PDF real vectorial generado servidor desde snapshots; no capturas pixeladas de cotas. Docker Compose con DB y storage. Configurar versiones compatibles verificando docs y lockfile; no usar “latest” sin lockfile. Evitá microservicios innecesarios, servicios de pago y dependencias propietarias obligatorias.

Estructura:
apps/web, apps/api, apps/worker;
packages/contracts, geometry, fabrication, nesting, pricing, domain, db, ui, documents, integrations;
docs, fixtures, tests, infra, .github/workflows cuando aplicable.
Separá cálculo puro de ORM/frontend. Motor compartido para preview pero API tiene autoridad. Usa Zod/JSON Schema, REST OpenAPI, errores tipados, schemaVersion, geometryVersion, configVersion. Guardá timestamps UTC e interfaz IANA timezone; demo America/Montevideo.

Scripts raíz (funcionando y documentados): install con lockfile, dev, build, lint, typecheck, test, test:integration, test:e2e, db:migrate, db:seed, verify. docker compose up -d para deps, .env.example sin secretos, health/readiness, reset demo explícitamente destructivo sólo local. CI ejecuta lint/typecheck/unit/integration/build/E2E y verifica migraciones. No imponer stack si repo existente ya tiene uno adecuado: justificá adaptación sin comprometer contratos.

### 4. Diseño y pantallas (implementar funcionales)

Portal de marca /t/:slug, responsive, idioma es-UY por defecto:
- Inicio orientado a diseñar, catálogo de plantillas propias con preview geométrica L/U/Z/C/omega/remate/libre, CTA subir plano o describir.
- Editor: izquierda plantilla/material/tramos y cota; centro sección SVG real con cuadrícula, pan/zoom, líneas, arcos, cotas seleccionables, grosor, labels claros, cara A/B, undo/redo y dibujo con click/touch; derecha costo/resultados/alertas y pestaña Three.js (extruye contorno real) y desarrollo plano con bandas de pliegues. Cambios exactos via tabla numérica, giro firmado y convención de ángulos. Agregar/eliminar segmento, duplicar/espejar con consistencia de cara, largo y cantidad. Autosave con revisión y manejo 409. Etiquetar precio estimado vs firme. No depender de WebGL para editar.
- Asistente de plano: upload PDF/JPG/PNG/WebP, preview original y lista de propuestas, evidencia, dudas y campos editables; texto natural y voz opcional si transcripción disponible. Fallback manual sin IA.
- Checkout/solicitud: proyecto, múltiples perfiles, datos nombre/empresa/teléfono/email, destino/dirección/localidad, retiro/envío, comentario y fecha solicitada. Revisar configuraciones antes de pedir presupuesto.
- Confirmación/cotización: dibujo vectorial, geometría y material exactos, cantidades/largos, costo, moneda/vigencia/plazo, aprobar revisión, PDF y estado. Enlace expirable con permiso de objeto, cuenta cliente opcional, historial y repetir.
- Backoffice: sidebar y rutas operativas dashboard, solicitudes/cotizaciones, pedidos, revisión técnica, planificador, corte, plegado, calidad/entregas, inventario, clientes, reportes, configuración y auditoría. Listas reales desde API, filtros, estados vacíos/loading/error, formularios CRUD completos, avisos claros de permisos. Tablet operario con controles grandes, QR y print. No gráficas de datos inventados.
- Config onboarding: tenant/plantas, usuarios/roles, máquinas guillotina/plegadora, herramientas, compatibilidad/calibraciones, catálogo/material/stock, reglas, tarifas, políticas de corte/merma, workflow, marca/documentos, horario, integraciones. Borrador, preview/test y publish versionado. Tenant B distinto para verificar aislamiento.

Estética industrial original propia: clara, grafito/navy, acento azul, verde/ámbar/rojo con texto, buen contraste, tabla compacta sin saturación; gráficos generados de geometría real. No incluir filler, botones sin función, badges decorativos o duplicar encabezados. Accesibilidad teclado, labels/aria, mensajes, focus, responsive 360–1440+, formatos locale con coma decimal. En terminal de planta mostrar sólo información requerida por rol.

### 5. Núcleo de dominio — construir primero y probar

Modelo canónico en mm, grados, sección XY, extrusión +Z, recorrido A→B, giro relativo firmado, ángulo interior = 180−abs(turn) para pliegue normal, radio interior Ri y espesor t. Segmentos y n−1 bends con IDs. Cada medida tiene modo/referencias (tangente, exterior virtual, interior virtual; globales como restricciones de plantilla) y tolerancia. Conservar input y sección resuelta; convertir cotas hacia rectas entre tangencias, offsets y arcos, sin sumar referencias incompatibles. Para cotas virtuales de radio r, retreat = r*tan(abs(turnRadians)/2); resolver lado interior/exterior real en pliegues alternos. Rechazar negativos, restricciones incompatibles, radio sin espacio, nonfinite, cero/segmentos degenerados, auto-intersección del material incluyendo offsets, n incorrecto, ángulos 180 o más y geometrías complejas. No crear perfil de sección variable u orificios automáticamente. No aproximar áreas desde pixeles.

BA = abs(turnRadians)*(Ri+K*t). OSSB=(Ri+t)*tan(abs(turnRadians)/2); BD=2*OSSB-BA sólo para cotas exteriores consistentes. Wflat=sum(rectas entre tangencias)+sum BA. Línea de zona de plegado centro geométrico de BA, no comando CNC. A_net = Wflat*L*Q/1e6. Mantener precisión en cálculo, redondear presentación con regla explícita. Seleccionar calibración por material/espesor/máquina/método/utillaje/radio/ángulo/version. Tabla de deducciones/BA sólo interpolación en rango homologado. Si falta dato, estimación marcada, nunca autorizar. Producir CanonicalSection, FlatPattern, BendList, geometryWarnings y hash canónico. 2D, 3D, desarrollo y PDF referencian mismo hash. Tests golden:
- U tangente 50,100,50, dos +90, t=1, Ri=1, K=.4 → BA 2.1991148575 cada; W=204.398229715; L=2000,Q=10 → A=4.0879645943 m².
- L cotas exteriores 50/100, +90, mismo t/Ri/K → W=148.1991148575.
- Signo -45 → interior 135; espejo no cambia W; cambiar vista no cambia geometría. Pruebas con giros mixtos y referencias admitidas, 30/45/90/135°, solapamientos, medidas límite.

Fabricability service: evalúa todas rutas guillotina + plegadora + utillaje + material. Respuesta machineCandidates y issues con code, path, severity, explanation, ruleVersion, requiredAction; PASS/REVIEW/BLOCK. Checar largos útiles corte/plegado, ancho, materiales/espesores compatibles, tablas aprobadas, flange/radio/ángulo, capacidad/condiciones de carga del fabricante, cara/veta, herramienta/estado y secuencia. Datos ausentes → REVIEW. Bloqueos duros nunca anulados. PASS es screening de requisitos implementados, no simulación industrial. Release separado por técnico con datos de ruta, configuración, secuencia, calibración y aprobación. Bends numerados geométricamente no son secuencia de máquina. Cambio ruta revalida. No generar valores de fuerza/posición CNC inventados. Guardar evidencia y motivo.

### 6. Corte, inventario y precio

SKU material/grado/t/color/cara/revestimiento; stockLot tipo bobina/chapa/retazo, ancho, largo disponible, lote, ubicación, estado/costo. Movimientos append-only y reserva transaccional. Evitar doble reserva bajo concurrencia. Agrupar por SKU/lote compatible, longitud blank y orientación. Plan determinista FFD de tiras por ancho útil, gap/márgenes de reglas reales, longitud/corte transversal aparte. Implementar validación de plan manual (cantidad exacta, sin overlap/sobre ancho o largo). Inventario finito; no crear stock infinito. Neto vs bruto vs retazo recuperable vs desperdicio. Fixture 1220×2000, ancho por tira 204.398229715, sin márgenes/gap DEMO, 10 uds → 2 paneles de 5 tiras, bruto 4.88 m², neto 4.0879645943, retazo/merma geométrica .7920354057. Método hipotético retirar cada tira desde borde y queda sobrante → 5 cortes longitudinales/panel =10; método diferente puede dar otro número. Count físico y facturable separados. Guardar corte transversal, recortes y pasadas de máquina reales. No declarar óptimo global FFD.

Precio server-side decimal: areaBillableM2*ratePerM2 + billedCuts*rateCut + billedBends*rateBend. Tarifas versionadas por SKU, largo/t y vigencia, modo venta o costo; área neta/merma/bruta según política; cortes físicos vs facturados; giros geométricos vs operaciones físicas/cobradas. Opcionales mínimos/preparación/embalaje/transporte/discount/tax/margen sin doble contar. Moneda/precisión y regla redondeo. Quote breakdown traceable, exact snapshot y expiración. DEMO UYU 1200/m², 80/corte, 100/pliegue, 20 pliegues, 10 cortes → neto 7705.56, bruto 8656.00 sin extras/impuesto. Nueva tarifa no modifica documentos anteriores. Stock no disponible/ambigüedad/calibración que no permite firme → revisión/estimación, no inventar total. Precio del cliente siempre recomputado por servidor. Tests: combinaciones de políticas, cero tarifa sólo si permitida expresamente, precisión, múltiples líneas, concurrencia y expiración.

### 7. Captura por IA y documentos

Adapter ExtractionProvider con interfaz y proveedor configurado por env/secrets. Upload seguro: bucket privado, tamaños/MIME real, hash, cuarentena/escaneo, parsers aislados, PDF páginas limitadas; archivos no confiables. OCR/visión produce JSON schema validado, no instrucciones ejecutables; no enviar otros tenants. Cada campo {fieldPath,rawText,value,unit,sourceFileId,page,boundingBox,confidence,status}. Valores ausentes null. UI original + cota propuesta, confirmar todas críticas, no automatizar aprobación. Texto “U 5/10/5 cm, 2 m, 10 piezas” convierte unidades propuestas y pregunta referencia, t, material, radio y cara. Sin proveedor, modo manual válido; fixture local explícitamente DEMO, jamás simular API funcionando. DXF lineal opcional con selección de modalidad sección vs flat; tipos no soportados revisión manual.

Generar PDF reales y SVG de aprobación/producción con revisión/hash, tenant, número, datos autorizados, unidades, escala indicativa, contorno, cotas, giros con dirección, material/t/radio, cara, largo/Q, fecha ingreso/vencimiento/comprometida, dirección/teléfono según permisos. Cotización externa no muestra costos internos. Orden corte: lote, bobina, layout, tiras W×L×Q, cortes, restos, lote y espacios de registro. Orden plegado: plano, bend IDs, tabla secuencia aprobada, máquinas/herramientas validadas, tolerancias, primera pieza y cantidades. Calidad y remito/entrega. QR a objeto/revisión autenticado o scoped; anterior visible como superseded y no ejecutable. Versiones inmutables, storage privado, checksum, generación idempotente.

### 8. Persistencia y API

Schema mínimo con tenant_id y compuesto FK tenant+id:
Tenant, Plant, User, Membership, Customer, Contact, Project, MaterialSKU, StockLot, StockMovement, Reservation, Machine, Tool, MachineTool, RuleSetVersion, BendCalibrationVersion, TemplateVersion, Profile, ProfileRevision, Attachment, ExtractionJob, ExtractionField, RFQ, RFQLine, FabricationEvaluation, TariffVersion, PricingPolicyVersion, CutPlan, CutPanel, CutStrip, Quote, QuoteRevision, QuoteLine, Acceptance, SalesOrder, OrderLine, TechnicalRelease, WorkOrder, Operation, ProductionRun, QualityCheck, Nonconformity, Delivery, DeliveryLine, Document, AuditEvent, OutboxEvent. IDs UUID, fechas UTC, money Decimal/numeric, qty int, index tenant/status/dates, unique revision/número, version optimistic, FKs y constraints. RLS con default deny y runtime role sin bypass; scopes explícitos también en dominio y workers. Snapshots incluyen contacto, geometría, tarifas, reglas, plan y versiones. No modificar congelados.

API /v1 con OpenAPI, DTO Zod, errores {code,message,field,details,requestId}, paginación e idempotencia. Implementar:
- público /public/:slug/catalog; auth/session y tenant memberships;
- POST profiles, PUT profiles/:id/draft (If-Match), POST profiles/:id/revisions, geometry/solve, fabricability/evaluate;
- attachments init/complete, extractions create/get;
- cut-plans/preview, quotes/preview, create/issue/accept (atomic stock, order, acceptance, outbox);
- orders/:id/technical-release, /plan; operations/:id/start, /complete, /hold, /rework;
- stock/receipts, /adjustments, /reservations; quality/checks, deliveries, documents/:id/download;
- admin CRUD, publish de machines/tools/materials/rules/tariffs/templates/users/branding/plants; reports/audit, webhooks.
Server tenant bound membership/slug, nunca payload. Códigos 401/403/404/409/422/429. Idempotency-Key y constraints para aceptación y transiciones críticas, transacciones con row locks. Events versionados en outbox con retries, dead letter y dedup; no datos privados por defecto.

### 9. Flujos de estado, permisos y seguridad

RFQ DRAFT→NEEDS_INPUT→READY_FOR_QUOTE; quote DRAFT→REVIEW_REQUIRED→ISSUED→ACCEPTED/REJECTED/EXPIRED/SUPERSEDED. Sólo ISSUED y vigente aceptable. Orden PENDING_STOCK/PENDING_TECHNICAL→RELEASED→PLANNED→IN_PRODUCTION→PARTIAL_READY/READY→PARTIAL_DELIVERED/DELIVERED; HOLD/CANCELLED autorizados. Operación QUEUED→READY→IN_PROGRESS→DONE, BLOCKED/REWORK. Plegado requiere corte DONE/liberado y calidad requisito entrega. Reservas HELD→CONSUMED/RELEASED/EXPIRED; cantidades coherentes. Cambiar dibujo requiere nueva revisión y reaceptación; actualización de tarifas no reescribe historia. No mutar status vía PATCH arbitraria. Auditoría actor, before/after relevante, motivo, rev, timestamp, request ID.

RBAC cliente, ventas, técnico, planificador, corte, plegado, QA/despacho, tenant admin, platform admin. Acciones combinables con roles pero isolate tenant/plant/owner; datos de precio/costo y contacto filtrados por permisos. Operarios sólo orden vigente técnicamente liberada, sin controles de máquina. Admin no puede dar permiso global por payload. Auth OIDC o segura local demo, hashing, session HttpOnly, CSRF, rate limit, MFA admins recomendado, email/link token hash+expiry+revoke, TLS producción, secretos env/secret manager, storage privado, logs sin secretos/PII y backups/restore tests. Validar acceso directo por IDs, list, documentos, exports, workers. Uploads aislados, no remote fetch/SSRF, prompt injection y validación de salida. No usar datos reales en fixtures.

### 10. Integración BMC 3D

Repositorio antecedente: https://github.com/matiasportugau-ui/liquid-cotizar-bmcuruguay-v2 (privado; verificar acceso autorizado). README y package.json consultados declaran Node >=20, Three.js, jsPDF, interactjs, @google/genai, ws; estudio 3D en preview/, copia public/, scripts/view.mjs, fachada Shopify y agente voz separados. No se auditó motor completo. Si accesible, inspeccionar AGENTS.md, docs/APP-STRUCTURE.md, docs/SDD.md, docs/ACCEPTANCE.md, reutilización autorizada de componentes/patrón cámara y PDF y voz; no copiar ciegamente ni asumir que calcula chapa. Crear BmcAdapter para externalProjectId / contact mapping / quote ref / signed scoped link, sin DB compartida. Widget/iframe futuro con CSP y origins permitidos. Mantener instalación independiente; si repo no accesible, documentar contrato y trabajar con fixture. No publicar Shopify ni modificar deploy actual.

### 11. Fases de construcción y gates

Fase A / foundation: proyecto, Compose, DB, auth, dos tenants semilla, RBAC/RLS, pruebas aislamiento, UI nav. Gate build+test; no tenant leak.
Fase B / design: geometric engine tests golden, SVG editor, Three.js, plantillas, configuraciones de materiales/máquinas y regla versionada, derivación flat pattern. Gate fixtures analíticos, editor editable, geometría inválida bloqueada.
Fase C / pricing: stock, cut plans, pricing rules, cotización PDF, cliente aprueba, orden/reserva idempotente. Gate fixture monetario, plan corte, concurrencia y snapshots.
Fase D / production: revisión técnica, liberación, planificador, corte, plegado, calidad, entrega, PDFs de planta y seguimiento. Gate E2E completo con incidencias/retrabajo/entrega parcial y controles rol/rev.
Fase E / assisted input: archivos privados, IA adapter, texto, evidencia, propuestas; no configurado manual. Gate archivo inseguro/review obligatorio, error proveedor recuperable.
Fase F / hardening: accesibilidad, responsive, observabilidad, backups, pruebas negativas, rendimiento, documentación, runbook y staging local/permitido. Gate suite completa, revisión visual desktop/mobile y PDF, auditoría de producción demo.
Si hay restricciones de entorno, reportar fase exacta, test ejecutado/no ejecutado, defecto, comando reproducible. No ocultar fallos ni compensar con mocks en producto final. MVP final incluye A–F; fase posterior sólo funciones fuera de alcance.

### 12. Matriz de aceptación mínima

Implementá y ejecutá AC01–AC24 del documento. Si no está disponible, mínimo:
1. Dos empresas y usuarios aislados incluso mediante IDs, archivos y eventos. Config distintos cambian resultado sin codebase duplicado.
2. Geometría U/L, arcos, ángulos, espejo; 2D/3D/flat misma rev. Cota negativa/NaN, radio solapado y giros no admitidos bloquean.
3. Largo 2440 límite demo pasa solo dicha comprobación, 2441 bloquea ruta, alternativa válida si existe; datos de máquina incompletos REVIEW.
4. Fixture optimización/cortes/moneda coincide; política configurable; no dinero float. Stock concurrencia sin duplicación.
5. Plano/IA dudoso exige confirmación; fallback manual y seguridad upload.
6. Solicitud, presupuesto, aceptación repetida una sola orden, tarifa nueva no altera versión anterior. Cambio de revisión invalida aceptación anterior para producir pieza distinta; edición concurrente 409.
7. No corte sin tech release, no plegado antes de corte, no entregar rechazados; retrabajo y parcial mantienen conciliación.
8. PDFs abren, contienen los datos, cotas y revisiones y se verifican visualmente; el anterior no autoriza ejecución. Cliente no accede costos internos.
9. Prueba E2E escritorio 1440 y móvil 390/tablet, sin botones inertes; accesibilidad teclado; procesos sobreviven reinicio contenedores.
10. CI reproducible build/linters/typecheck/unit/integration/e2e, migrations y seed limpios; backup/restore; no demo en producción.
Reportar PASS/FAIL/SKIPPED con evidencia. Para producción real, UAT con calibraciones firmadas por técnico, capacidades de fabricante, política comercial y pruebas de muestras; nunca recomendar go-live sin esto.

### 13. Entrega y definición de terminado

Entregar repositorio completo, README con quickstart (pasos exactos desde clone), .env.example, lockfile, Docker Compose, migrations, seeds 2 tenants con perfiles y precios DEMO, usuarios por rol y credenciales de demo sólo locales, URL de entorno local, video/capturas opcionales de pantallas y PDFs ejemplo, OpenAPI, ERD y flujos, ADRs, matriz requisitos/pruebas, reportes de test y limitaciones, plan de despliegue/rollback/backup/restore, instrucciones onboarding por taller, guía técnico/operario y backlog post-MVP. Verificar instalación desde limpio y conservar logs. No commit secretos, ni datos de clientes reales. Versionar cambios coherentes sin tocar repos externos.

Resultado que espero: poder iniciar el sistema localmente, crear un perfil real editable, verlo en 2D/3D/desarrollo, cambiar tarifario y maquinaria por tenant, cotizar, aceptar, reservar stock, liberar técnicamente, descargar órdenes y simular registro de fabricación, control y entrega con persistencia. Todo caso no soportado se informa explícitamente y deriva a revisión. Empezá ahora por inspección y plan, luego implementá por fases hasta demostrar el flujo; no te detengas en una propuesta de arquitectura.
