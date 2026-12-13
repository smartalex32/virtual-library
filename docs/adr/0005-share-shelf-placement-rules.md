# Share shelf placement rules across 2D and 3D

Two books with the same spine thickness can occupy very different amounts of shelf space when one faces outward. The shelf placement module owns fit, orientation, and the saved arrangement for both interfaces. It uses continuous shelf space with snapping and precise adjustment so the renderer can animate an arrangement without deciding where books settle.

## Consequences

Upright, leaning, stacked, face-out, and angled placements must fit within the available width and height, with modest depth overhang allowed. An insertion previews the smallest necessary shift before confirmation. Removals preserve gaps by default, with optional shelf compaction and controlled settling within a stack.

Automatic changes respect locks and reserved gaps. Readers can undo and redo spatial operations during the session and save named snapshots for longer-term restoration.

An unplaced volume remains unshelved. A reader with 25 shelved copies and 775 waiting needs a recommendation for 800 copies even if they keep the Reading Nook. The recommendation estimates demand while placement determines actual fit.
