// A translucent stand-in for a bookcase while its new place is only a preview.
import * as THREE from 'three'
import type { BookcasePreview } from '../bookcases'
import { bookcaseFrame } from './furniture'

export type GhostPreview = Pick<BookcasePreview, 'entry' | 'status' | 'unchanged'>

const colours = { valid: '#f0c768', narrow: '#ff9d3b', blocked: '#ff4a38' }
/** The carved case with its plinth and cornice. */
const size = { width: 0.8, height: 1.5, front: 0.335, back: 0.035 }

export function buildGhost(scene: THREE.Scene) {
  const depth = size.front + size.back
  const box = new THREE.BoxGeometry(size.width, size.height, depth)
  box.translate(0, size.height / 2, (size.front - size.back) / 2)
  const fill = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.26, depthWrite: false, toneMapped: false })
  // The outline and arrow show through furniture, so a hidden conflict is still visible.
  const line = new THREE.LineBasicMaterial({ transparent: true, depthTest: false, toneMapped: false })
  const mark = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  })
  // Points out of the open shelves.
  const arrow = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
    -0.13, 0.02, size.front + 0.06, 0.13, 0.02, size.front + 0.06, 0, 0.02, size.front + 0.26,
  ], 3))
  const body = new THREE.Mesh(box, fill)
  const group = new THREE.Group()
  group.name = 'bookcase preview'
  group.add(body, new THREE.LineSegments(new THREE.EdgesGeometry(box), line), new THREE.Mesh(arrow, mark))
  group.traverse(object => {
    object.raycast = () => {}
    object.renderOrder = 10
  })
  group.visible = false
  group.matrixAutoUpdate = false
  scene.add(group)
  return (preview: GhostPreview | null) => {
    group.visible = !!preview
    if (!preview) return
    const colour = colours[preview.unchanged ? 'valid' : preview.status]
    for (const material of [fill, line, mark]) material.color.set(colour)
    // A case standing where it is needs only an outline to show that it is chosen.
    body.visible = !preview.unchanged
    group.matrix.copy(bookcaseFrame(preview.entry))
    group.updateMatrixWorld(true)
  }
}
