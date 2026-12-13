# Render shelves at the detail visible to the reader

The catalog may contain 7,500 books even when the reader can see only a few bays. At 256 × 384 pixels and four bytes per pixel, 7,500 uncompressed covers alone would occupy about 2.75 GiB before mipmaps. Budget for the visible scene and stream detail on demand.

## Consequences

Use Three.js with [WebGL 2](https://threejs.org/docs/pages/WebGLRenderer.html) as the baseline. Start with the current room and nearby doorways. Limit distant views to simplified architecture and shelf silhouettes. Cull by room, line of sight, and bookcase bay. On teleport, prioritize the destination and cancel obsolete requests.

Group common book shapes into [instances](https://threejs.org/docs/pages/InstancedMesh.html) by visible bay and material. Use small shared texture sheets for generated spine art, with readable text in Shelf Focus. Map the [picked instance](https://threejs.org/docs/pages/Raycaster.html) back to the stable copy identity. Refresh bounds after moves. Give only inspected or carried volumes the detailed opening model, page animation, and high-resolution artwork. Leave the saved placement untouched.

Use compressed modular assets, baked indirect lighting, and a bounded set of nearby dynamic lights. Scale resolution, shadow detail, reflections, particles, and prefetch distance before sacrificing book legibility or interaction. Bound texture memory, release unloaded resources, pause hidden scenes, and offer a low-power Ambient Mode. Recover from graphics context loss using saved state. Keep 2D access independent of graphics initialization.

## Validation targets

Aim for 60 frames per second on a representative laptop and 30 on a midrange phone during sustained navigation, with 95th-percentile frame times near 16.7 and 33.3 milliseconds respectively. Measure cold entry, time to a selectable shelf, draw calls, frame stalls, texture memory, and repeated room changes. Check a dense rotunda, a high-effects room, and a mixed-theme doorway on physical devices. These are hypotheses until measured.

Run the full experience at 1,000, 7,500, and 7,501 copies to cover the architectural boundary. Test navigation at 25,000 and stress at 100,000. If performance misses, reduce visible work and asset resolution before reducing the catalog size.
