# Estudio 3D de «Hei» — Guía de Cambios Rápidos para Futuros Drops

Esta carpeta contiene toda la base reutilizable de **«Hei»**, el avatar/mascota 3D caricaturizado de **ACRETA** generado sobre GPU local (`RTX 4060`) y optimizado en **Blender 5.0.1**.

## Estructura
- `concepts/` — Referencias maestras (`hei-hero-bust.png`, `hei-front-apose.png`, `hei-back-apose.png`, `hei-turnaround.png`, `hei-drop001-concept.png`) y textura horneada `hei-basecolor-2k.png`.
- `models/` — `hei-master.blend` (escena editable en Blender), `hei-shape.glb` (escultura multivista), `hei-runtime.glb` (modelo final optimizado para web, ~2.9 MB).
- `renders/` — 5 vistas de inspección (`check-front`, `check-34`, `check-side`, `check-back`, `check-face`).
- `scripts/` — Scripts automatizados para reconstruir y optimizar nuevos vestuarios en 3 pasos.

---

## Cómo cambiar la ropa de «Hei» para un nuevo Drop (en 3 pasos)

1. **Generar el nuevo outfit manteniendo la base de Hei:**
   Usando `concepts/hei-front-apose.png` (y la foto de la nueva prenda intervenida, igual que hicimos con `concepts/hei-drop001-concept.png`), genera la vista frontal `A-pose` y trasera `A-pose` con fondo `#DCDCDC` plano y guárdalas como `concepts/drop002-front.png` y `concepts/drop002-back.png`.

2. **Reconstruir la malla multivista en tu RTX 4060:**
   ```powershell
   .\.venv\Scripts\python.exe scripts\generate-local-3d.py --front concepts\drop002-front.png --back concepts\drop002-back.png
   ```

3. **Proyectar textura 2K y exportar para la web en Blender 5.0:**
   ```powershell
   .\.venv\Scripts\python.exe scripts\prepare-projected-textures.py
   & "C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" --background --python scripts\blender-prep.py -- --out models\hei-drop002-runtime.glb
   ```

El `.GLB` resultante queda automáticamente escalado a `1.70 m`, apoyado en el suelo (`Y=0`), optimizado (~75k triángulos, < 4 MB) y listo para cargarse en `hei-3d.html` o en la portada de `index.html`.
