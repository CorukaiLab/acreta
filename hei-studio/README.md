# HEI 3D Studio · Base Reutilizable de Personaje (V2)

Pipeline local para reconstruir, texturizar, vestir y publicar al avatar oficial **Hei** de ACRETA usando NVIDIA CUDA (RTX 4060 / 8 GB VRAM) y Blender 5.0.1.

## Arquitectura V2 (Calidad Pixar / Accesorios 3D Separados)
1. **Plantilla limpia de 4 vistas sin gafas (`hei-studio/concepts/v2/`):**
   - `hei-v2-front.png`, `hei-v2-left.png`, `hei-v2-right.png`, `hei-v2-back.png` -> normalizadas a `1024×1024` (`rgba-{front,left,right,back}.png` + `rgba-strip.png`) mediante `hei-studio/scripts/generate-v2-3d.py`.
2. **Malla 3D multi-vista de alta densidad:**
   - Reconstruida localmente con `tencent/Hunyuan3D-2mv` (`hunyuan3d-dit-v2-mv`, `octree_resolution=384`, 35 pasos, 4 vistas) -> `hei-studio/models/hei-v2-shape.glb`.
3. **UV continua en rostro + Horneado 2K con ray-cast BVH y mapa PBR:**
   - `hei-studio/scripts/blender-v2-bake-prep.py`: limpia islas sueltas, normaliza exactamente a `Z = 0.000..1.700 m`, suaviza piel (`SkinSmooth`), diezma a `~120k` triángulos, proyecta el rostro como **una sola isla UV continua sin cortes** y calcula oclusión por ray-cast BVH.
   - `hei-studio/scripts/bake-v2-textures.py`: genera `hei-v2-albedo-2k.png` (muestreo bilineal + relleno Voronoi sin sangrado negro + brazos aislados a A-pose) y `hei-v2-roughness-2k.png` (ojos húmedos `0.07`, labios `0.28`, piel `0.55`, pelo `0.42`, tejidos `0.86`, botas `0.30`).
4. **Accesorios 3D reales modulables + GLB web:**
   - `hei-studio/scripts/blender-v2-master.py`: construye en 3D independiente sobre coordenadas reales del rostro `HeiGlassesFrame`, `HeiGlassesLenses` (cristal translúcido), `HeiEarrings` (aros + ear cuff) y `HeiStarPendant` (estrella ACRETA en el esternón), guarda `hei-master-v2.blend` y exporta `hei-studio/models/hei-runtime.glb` (~4.3 MB).

## Cómo vestir a Hei con un nuevo Drop en 3 pasos
1. **Generar las 4 vistas del nuevo Drop** tomando `hei-studio/concepts/v2/hei-v2-front.png` (mismo rostro/pelo/pose) cambiando únicamente la prenda.
2. **Re-ejecutar reconstrucción / horneado local:**
   ```powershell
   & "hei-studio\.venv\Scripts\python.exe" "hei-studio\scripts\generate-v2-3d.py"
   & "C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" --background --python "hei-studio\scripts\blender-v2-bake-prep.py"
   & "hei-studio\.venv\Scripts\python.exe" "hei-studio\scripts\bake-v2-textures.py"
   & "C:\Program Files\Blender Foundation\Blender 5.0\blender.exe" --background --python "hei-studio\scripts\blender-v2-master.py"
   ```
3. **Previsualizar y grabar Reels 9:16** en `hei-3d.html` (`Modo Reels 9:16` + botón interactivo `🕶️ Gafas Y2K` + `Escáner Nova`).
