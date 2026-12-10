# Fase 1.5 · Auditoría de movimiento (Catálogo en celular)

Vara: "¿Saldría así en una app de Apple?". Se revisó cada interacción del Catálogo nuevo en 390 px.
Medido antes de tocar nada (versión de producción local, sin freno de red; Mac):
cuadrícula visible a los 0,80 s de recargar y a los 0,60 s desde Inicio; fotos de la cuadrícula **5,8 MB** la primera vez
(siete fotos originales de hasta 1,9 MB cada una, de hasta 4000 px); JavaScript de la página 469 KB comprimido (22 KB son del Catálogo).

| Interacción | Hoy | Problema | Objetivo | Técnica |
|---|---|---|---|---|
| Primera carga | Esqueleto hasta que llegan 5 consultas; fotos originales | Espera en cadena (tienda → catálogo) y 5,8 MB de fotos que además se decodifican en el hilo principal | Productos en la primera pintura cuando ya se abrió antes; fotos de tarjeta de ~40–70 KB | Copia del último catálogo en el equipo (se borra al cambiar de cuenta); pedir el catálogo sin esperar la tienda; fotos achicadas por Next (`/_next/image`, 640 px en tarjeta, 1200 px en detalle); primeras 4 fotos con prioridad, el resto perezosas |
| Entrada de la cuadrícula | Todas las tarjetas suben (600 ms + 45 ms × hasta 12) cada vez que se monta | Lenta (hasta 1,2 s) y se repite al volver | Solo la primera vez que se abre la app, solo 8 tarjetas, todo listo en ≤ 450 ms | Animación CSS de 240 ms, 30 ms entre tarjetas, solo `transform`/`opacity`, relleno `backwards` (no deja nada puesto) |
| Scroll con profundidad | `view()` con escala, opacidad y **blur(3px)** | El blur repinta en cada cuadro | 60 fps | Mismo `view()` sin blur; `content-visibility: auto` en tarjetas fuera de pantalla |
| Chips, buscar, ordenar | La cuadrícula salta de golpe | Salto duro | Las tarjetas que se quedan se deslizan a su nuevo lugar; las nuevas aparecen | FLIP: se mide antes del cambio, se anima `transform` con resorte (0,34 s, sin rebote); las nuevas, opacidad + escala .96 → 1. Interrumpible: un cambio a mitad parte desde donde va cada tarjeta |
| Chip elegido | Cambia color | Sin vida | Pequeño "pop" | Escala .94 → 1 con resorte leve |
| Tocar cualquier botón | `:active` (en iPhone llega tarde o no llega) | No responde en el mismo cuadro | Responde al apoyar el dedo | `pointerdown` marca `data-pres` → escala .96; se suelta solo si el dedo hace scroll; sin resaltado gris; `touch-action: manipulation` |
| Abrir producto (morph) | Anima `left/top/width/height/border-radius` 540 ms + 30 ms de espera; la foto original se decodifica durante la animación | Repinta y recalcula cada cuadro; tirones con fotos grandes; se siente pesado | Tarjeta → detalle en ~0,42 s sin rebote visible | Copia fija del tamaño del hero movida solo con `transform` (traslado + escala pareja) y `clip-path` para recortar y redondear; misma foto ya cargada (`decode()` antes de arrancar); la cuadrícula baja a .94 y se oscurece con el mismo resorte |
| Contenido del detalle | Bloques de 600 ms desde 200 ms; barra a 1,4 s; curva a 1,8 s | Tarda casi 2 s en quedar quieto; la barra anima `width` y la curva `stroke-dashoffset` | Bloques de 350 ms cada 30 ms desde 120 ms; barra y curva terminadas a ~600 ms | Barra con `scaleX`; curva destapada con `clip-path`; todo con la curva de salida fuerte |
| Cerrar producto | Morph a 540 ms; si se cerraba a medio abrir, saltaba | No interrumpible | Vuelve exactamente a la tarjeta (aunque la cuadrícula haya bajado); se puede cerrar a mitad de la apertura y abrir a mitad del cierre | El mismo resorte cambia de destino desde la posición y velocidad actuales |
| Presentaciones / En tu tienda | Interruptor con curva de rebote fija | Bien, pero sin física | Pulgar con resorte leve | `linear()` generado desde el resorte "pop" |
| Editar (entrar) | **No animaba**: la capa se montaba ya abierta | Aparece de golpe | Entra por la derecha (~0,42 s), el detalle se corre 30 % y se oscurece | `useCapa` monta cerrado y anima al siguiente cuadro; el resorte mueve las tres capas juntas |
| Editar (volver) | Botón atrás | Sin gesto | Deslizar desde el borde izquierdo sigue el dedo; al soltar decide por posición proyectada con la velocidad | `useArrastre` (eventos táctiles, solo frena el scroll si el gesto es nuestro) + proyección de Apple + resorte que hereda la velocidad |
| Foto en Editar | Esperaba a subir para verse | Lento, sin respuesta | Se ve al instante y aparece con un pop; Guardar espera a que termine de subir | Vista previa local mientras sube |
| Ojo de presentación | Cambia el ícono de golpe | Salto | El ícono aparece con pop | Re-montar el ícono con escala .7 → 1 |
| Esconder (confirmar) | Sube con curva; al cancelar desaparece de golpe | Salida brusca | Sube con resorte y baja igual | Hoja con resorte; salida de 160 ms antes de desmontar |
| Guardar cambios | Espera al servidor y luego cierra | Lento | El cambio se ve al instante; check en el botón y vuelve al detalle; si falla, se deshace con aviso | Cambio optimista en la caché del catálogo (`mutate` con `rollbackOnError`) |
| Crear (abrir) | **No animaba**: se montaba ya abierta | Aparece de golpe | Sube con resorte; el fondo se achica un poco como en iOS | `useCapa` + resorte "hoja"; cuadrícula a .94 |
| Crear (cerrar) | Botón X o tocar fuera | Sin gesto | Arrastrar hacia abajo desde arriba de la hoja o cuando el contenido está arriba; sigue el dedo con resistencia hacia arriba | `useArrastre` + caucho + proyección |
| Pasos de Crear | Tira horizontal con curva fija; barra de progreso anima `width` | Barra recalcula diseño | Pasos deslizan con resorte (al volver, al revés); barra crece con `scaleX` | Transición con `linear()` del resorte "empuje" |
| Elegir productos del combo | `+` → contador crece con curva fija | Bien | Contador y número con pop al cambiar | Pop con resorte leve; el número se re-monta |
| Avisos (toast) | Una sola animación de 2,6 s | Sale como entra, sin física | Entra con resorte leve, sale en 160 ms | Clases de entrada y salida |
| Banner de pedidos | Pulso infinito en el ícono | Aceptable (solo `transform`/`opacity`) | Igual | Se deja; aún no se toca (Fase 5) |
| Menos movimiento | Duraciones de 1 ms | Correcto pero brusco | Cambios por desvanecimiento corto | Con "reducir movimiento" los resortes se vuelven fundidos de 200 ms y no se desplaza nada |
