// A translucent stand-in for a bookcase while its new place is only a preview.
import * as THREE from 'three'
import type { BookcasePreview } from '../bookcases'
import { bookcaseFrame } from './furniture'
import { bookcaseDimensions3D } from './layout'

export type GhostPreview = Pick<BookcasePreview, 'entry' | 'status' | 'unchanged'>

const colours = { valid: '#f0c768', narrow: '#ff9d3b', blocked: '#ff4a38' }

export function buildGhost(scene: THREE.Scene) {
  // One unit box on the floor, scaled to the case with its plinth and cornice.
  const box = new THREE.BoxGeometry()
  box.translate(0, 0.5, 0)
  const fill = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.26, depthWrite: false, toneMapped: false })
  // The outline and arrow show through furniture, so a hidden conflict is still visible.
  const line = new THREE.LineBasicMaterial({ transparent: true, depthTest: false, toneMapped: false })
  const mark = new THREE.MeshBasicMaterial({
    transparent: true, opacity: 0.85, depthTest: false, side: THREE.DoubleSide, toneMapped: false,
  })
  // Points out of the open shelves.
  const arrow = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([
    -0.13, 0.02, 0.06, 0.13, 0.02, 0.06, 0, 0.02, 0.26,
  ], 3))
  const body = new THREE.Mesh(box, fill)
  const outline = new THREE.LineSegments(new THREE.EdgesGeometry(box), line)
  const pointer = new THREE.Mesh(arrow, mark)
  const group = new THREE.Group()
  group.name = 'bookcase preview'
  group.add(body, outline, pointer)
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
    const { plinthHalf, plinthFront, plinthBack, caseTop } = bookcaseDimensions3D(preview.entry.config)
    for (const shape of [body, outline]) {
      shape.scale.set(plinthHalf * 2, caseTop, plinthFront + plinthBack)
      shape.position.z = (plinthFront - plinthBack) / 2
    }
    pointer.position.z = plinthFront
    group.matrix.copy(bookcaseFrame(preview.entry))
    group.updateMatrixWorld(true)
  }
}
