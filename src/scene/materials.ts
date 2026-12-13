import * as THREE from 'three'
import {
  floorBoards, freestone, glow, ivyLeaf, leather, linen, panelling, pile, quarries, rug, rugFringe, tufting,
  stone, tartan, walnut, type Rng,
} from './textures'

/** Shared materials. `userData.uv` gives metres per texture tile for box-projected UVs. */
export function makeMaterials(rng: Rng, q: number) {
  const floor = floorBoards(rng, q)
  const wood = walnut(rng, q)
  const panel = panelling(rng, q)
  const ashlar = stone(rng, q)
  const dressedStone = freestone(rng, q)
  const hide = leather(rng, q)
  const tufts = tufting(rng, q)
  const wool = tartan(rng, q)
  const carpet = rug(rng, q)
  const pileNormal = pile(rng)
  pileNormal.repeat.set(14, 22)

  const std = (name: string, params: THREE.MeshStandardMaterialParameters, uv?: [number, number]) => {
    const m = new THREE.MeshStandardMaterial({ name, ...params })
    if (uv) m.userData.uv = uv
    return m
  }
  const n = (s: number) => new THREE.Vector2(s, s)

  return {
    floor: std('floor', { map: floor.map, normalMap: floor.normal, roughnessMap: floor.rough, roughness: 1, normalScale: n(0.26) }, [2, 2]),
    ceiling: std('ceiling', { map: floor.map, normalMap: floor.normal, color: '#ba8663', roughness: 0.85 }, [2, 2]),
    panel: std('panelling', { map: panel.map, normalMap: panel.normal, roughness: 0.76, normalScale: n(0.56) }, [1.05, 4.2]),
    walnut: std('walnut', { map: wood.map, normalMap: wood.normal, roughness: 0.48, normalScale: n(0.31) }, [0.6, 0.6]),
    oak: std('carved oak', { map: wood.map, normalMap: wood.normal, color: '#c8a088', roughness: 0.5, normalScale: n(0.6) }, [0.6, 0.6]),
    caseBack: std('case back', { map: wood.map, normalMap: wood.normal, color: '#d9a27c', roughness: 0.62, normalScale: n(0.4) }, [0.5, 0.5]),
    beam: std('beams', { map: wood.map, normalMap: wood.normal, color: '#8a6a58', roughness: 0.6 }, [1.2, 1.2]),
    stone: std('stone', { map: ashlar.map, normalMap: ashlar.normal, roughnessMap: ashlar.rough, roughness: 1, normalScale: n(1.1) }, [2, 2]),
    dressed: std('dressed stone', { map: dressedStone.map, normalMap: dressedStone.normal, roughness: 0.9, normalScale: n(0.32) }, [0.46, 0.46]),
    leather: std('leather', { map: hide.map, normalMap: hide.normal, roughnessMap: hide.rough, roughness: 1, normalScale: n(0.24) }, [0.5, 0.5]),
    tufted: std('buttoned leather', { map: tufts.map, normalMap: tufts.normal, roughness: 0.6, normalScale: n(0.54) }),
    tartan: std('tartan', { map: wool.map, normalMap: wool.normal, roughness: 0.95, side: THREE.DoubleSide, alphaTest: 0.5 }),
    rug: std('rug', { map: carpet, normalMap: pileNormal, roughness: 0.96, normalScale: n(0.8) }),
    fringe: std('rug fringe', { map: rugFringe(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 1 }),
    linen: std('linen', { map: linen(rng), roughness: 0.9 }),
    brass: std('brass', { color: '#c8963e', metalness: 0.78, roughness: 0.34 }),
    agedBrass: std('aged brass', { color: '#9c7434', metalness: 0.72, roughness: 0.42 }),
    porcelain: std('porcelain', { color: '#f3eee4', roughness: 0.18 }),
    rim: std('porcelain rim', { color: '#4f6b45', roughness: 0.25 }),
    tea: std('tea', { color: '#3b1a08', roughness: 0.05 }),
    paper: std('paper', { color: '#e6d9bb', roughness: 0.9 }),
    wax: std('wax', { color: '#efe4c8', roughness: 0.55, emissive: '#ff9a40', emissiveIntensity: 0.12 }),
    berry: std('berries', { color: '#b0161a', roughness: 0.3 }),
    twig: std('twigs', { color: '#3a2314', roughness: 0.8 }),
    ivy: std('ivy', { map: ivyLeaf(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55 }),
    // Unbatched.
    shade: new THREE.MeshBasicMaterial({ name: 'lamp glass', vertexColors: true, toneMapped: false, side: THREE.DoubleSide }),
    bulb: new THREE.MeshBasicMaterial({ name: 'bulb', color: '#fffae8', toneMapped: false }),
    flame: new THREE.MeshBasicMaterial({ name: 'flame', color: '#ffd68a', toneMapped: false }),
    halo: new THREE.SpriteMaterial({ map: glow(), color: '#ffcf8a', blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }),
    glass: new THREE.MeshStandardMaterial({ name: 'leaded glass', map: quarries(), color: '#dfe6f0', transparent: true, roughness: 0.08, metalness: 0, depthWrite: false }),
    crystal: new THREE.MeshStandardMaterial({ name: 'crystal', color: '#e8eef5', transparent: true, opacity: 0.32, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide }),
  }
}

export type Materials = ReturnType<typeof makeMaterials>
