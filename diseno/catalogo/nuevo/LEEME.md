# Catálogo · carpeta de diseño aprobado

Aprobado por Félix el 1 de diciembre de 2026. Esta carpeta es lo que Claude Code debe construir.

- `SPEC.md`: especificación completa, en inglés para Claude Code.
- `prototipos/`: abre cualquier archivo en el navegador y pruébalo como la app real.
  - `catalogo-celular.html` y `catalogo-pc.html`: el catálogo del emprendedor, con detalle, editar, crear y pedidos.
  - `mi-tienda-celular.html` y `mi-tienda-pc.html`: la personalización de la tienda, con vista previa en vivo.
  - `tienda-cliente-{celular|pc}-{boutique|toul|vibrante}.html`: lo que ve el cliente, en los 3 estilos.
- `capturas/`: cada pantalla, en el orden del flujo, para celular y PC (solo en el computador; no se suben al repo).
- `videos/`: las animaciones que hay que copiar.
- `referencias/`: la tienda hecha con Lovable que tenemos que superar (solo en el computador; no se sube porque es una tienda real).

Los videos no se suben a GitHub (están en `.gitignore`).

## En producción

El Catálogo nuevo entró a `main` el 9 de diciembre de 2026 en un solo commit: `bed2ce3` (squash de la rama `catalogo-redesign`). Producción: https://toul.app

### Cómo devolverlo (rollback)

Desde la carpeta del proyecto, con `main` al día:

```bash
git checkout main && git pull origin main
git revert --no-edit bed2ce3
git push origin main
```

Vercel publica el cambio solo, en unos 2 minutos. La base de datos no se toca: las funciones nuevas quedan sin uso y la tienda vieja (`toul_public_catalog`) sigue ahí como respaldo. Este LEEME está en otro commit, así que el revert no choca con él.

