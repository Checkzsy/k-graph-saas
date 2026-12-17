<template>
  <section ref="root" class="graph-space" aria-label="三维实体关系图">
    <canvas ref="canvas" tabindex="0" aria-label="三维图谱，可拖动旋转，滚轮缩放，方向键旋转，空格暂停"
      @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="drag = null"
      @wheel.prevent="wheel" @keydown="keys" />
    <div v-if="!scene.nodes.length" class="space-empty" role="status">
      <Orbit :size="38" /><strong>此视图暂无实体</strong><span>请先在知识图谱中完成关系抽取。</span>
    </div>
    <template v-else>
      <div class="space-tools">
        <button type="button" :aria-label="spin ? '暂停旋转' : '自动旋转'" @click="toggle">
          <component :is="spin ? Pause : Play" :size="15" />
        </button>
        <button type="button" aria-label="放大三维图谱" @click="zoom(1.2)"><Plus :size="15" /></button>
        <button type="button" aria-label="缩小三维图谱" @click="zoom(1 / 1.2)"><Minus :size="15" /></button>
        <button type="button" aria-label="重置三维视图" @click="reset"><RotateCcw :size="15" /></button>
      </div>
      <select aria-label="定位三维实体" :value="selected" @change="choose($event.target.value)">
        <option value="">定位实体 · {{ scene.nodes.length }}</option>
        <option v-for="n in scene.nodes" :key="n.id" :value="n.id">{{ n.name }} · {{ n.type }}</option>
      </select>
      <ul v-if="!focus" class="legend">
        <li v-for="[name, color] in [...scene.types].slice(0, 7)" :key="name"><i :style="{ backgroundColor: color }" />{{ name }}</li>
      </ul>
      <section v-else class="space-detail">
        <button type="button" aria-label="关闭实体详情" @click="choose('')"><X :size="14" /></button>
        <strong>{{ focus.name }}</strong>
        <span>{{ focus.type }} · {{ focus.degree }} 条相邻关系</span>
        <button v-for="(link, i) in focus.links" :key="i" type="button" @click="choose(link.other.id)">
          {{ link.forward ? '→' : '←' }} {{ link.label }} · {{ link.other.name }}
        </button>
      </section>
      <span v-if="graph.limited" class="limit">仅显示最多 500 个实体和 1,000 条关系</span>
    </template>
  </section>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { Minus, Orbit, Pause, Play, Plus, RotateCcw, X } from '@lucide/vue'
import { usePreferredReducedMotion } from '@vueuse/core'
import { buildScene, project } from '../model/space'

const props = defineProps({ graph: { type: Object, required: true } })
const root = ref(null)
const canvas = ref(null)
const reduced = usePreferredReducedMotion()
const spin = ref(reduced.value !== 'reduce')
const selected = ref('')
const scene = shallowRef(buildScene(props.graph))
const focus = computed(() => scene.value.points.get(selected.value))
let width = 0, height = 0, yaw = -0.2, pitch = 0.18, scale = 1
let frame, observer, last = 0, drag = null
let points = []

function reset() {
  yaw = -0.2
  pitch = 0.18
  scale = 1
  choose('')
}
function toggle() { spin.value = !spin.value; update() }
function zoom(factor) { scale = Math.max(0.35, Math.min(4, scale * factor)); update() }
function choose(id) {
  selected.value = id
  const p = focus.value
  if (p) {
    spin.value = false
    yaw = Math.atan2(p.x, p.z)
    pitch = Math.atan2(p.y, Math.hypot(p.x, p.z))
  }
  update()
}
function keys(event) {
  const relative = { ArrowUp: [0, -0.14], ArrowDown: [0, 0.14], ArrowLeft: [-0.14, 0], ArrowRight: [0.14, 0] }
  if (event.key === ' ') { event.preventDefault(); toggle(); return }
  if (event.key === 'Escape') return choose('')
  const d = relative[event.key]
  if (!d) return
  event.preventDefault()
  spin.value = false
  yaw += d[0]
  pitch += d[1]
  update()
}
function down(event) {
  canvas.value.setPointerCapture(event.pointerId)
  drag = { x: event.clientX, y: event.clientY, yaw, pitch, moved: false }
}
function move(event) {
  if (!drag) return
  const dx = event.clientX - drag.x
  const dy = event.clientY - drag.y
  if (Math.hypot(dx, dy) < 4 && !drag.moved) return
  drag.moved = true
  spin.value = false
  yaw = drag.yaw + dx * 0.009
  pitch = drag.pitch + dy * 0.009
  update()
}
function up(event) {
  if (drag && !drag.moved) {
    const rect = canvas.value.getBoundingClientRect()
    const x = event.clientX - rect.left, y = event.clientY - rect.top
    const hit = points.findLast(p => Math.hypot(p.x - x, p.y - y) < p.radius + 6)
    choose(hit?.node.id || '')
  }
  drag = null
}
function wheel(event) { zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1) }

function resize() {
  if (!root.value) return
  width = root.value.clientWidth
  height = root.value.clientHeight
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  canvas.value.width = Math.round(width * dpr)
  canvas.value.height = Math.round(height * dpr)
  canvas.value.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0)
  update()
}

/** 逐帧按深度绘制，命中取最靠近观察者的节点。静止、隐藏或卸载不消耗动画帧。 */
function draw(now) {
  if (!canvas.value || !width || !height || document.hidden) return
  if (spin.value && last && now - last < 32) { frame = requestAnimationFrame(draw); return }
  if (spin.value) yaw += Math.min(50, now - last) * 0.00017
  last = now
  const ctx = canvas.value.getContext('2d')
  ctx.clearRect(0, 0, width, height)
  // 屏幕空间的柔光不改变可选中的节点半径和真实距离。
  if (scene.value.nodes.length) {
    ctx.save()
    ctx.translate(width / 2, height / 2)
    ctx.strokeStyle = '#96ccff26'
    ctx.lineWidth = 0.9
    const r = Math.min(width * 0.45, height * 0.43) * scale
    for (const tilt of [-0.34, 0.36]) {
      ctx.beginPath()
      ctx.ellipse(0, 0, r * 1.25, r * 0.56, tilt + Math.sin(yaw) * 0.12, 0, Math.PI * 2)
      ctx.stroke()
    }
    ctx.restore()
  }
  const projected = new Map(scene.value.nodes.map(n => [n.id, { ...project(n, yaw, pitch, scale, width, height), node: n }]))
  points = [...projected.values()].sort((a, b) => a.z - b.z)
  const near = new Set(focus.value?.links.map(l => l.other.id))
  for (const { a, b } of scene.value.edges) {
    const start = projected.get(a.id), end = projected.get(b.id)
    const highlighted = selected.value === a.id || selected.value === b.id
    ctx.globalAlpha = selected.value ? (highlighted ? 0.98 : 0.075) : 0.31 + (start.z + end.z) * 0.12
    ctx.strokeStyle = highlighted ? '#98edff' : a.color
    ctx.lineWidth = highlighted ? 2 : 1.15
    ctx.beginPath()
    ctx.moveTo(start.x, start.y)
    ctx.lineTo(end.x, end.y)
    ctx.stroke()
    if (highlighted) {
      const angle = Math.atan2(end.y - start.y, end.x - start.x)
      const x = end.x - (end.radius + 2) * Math.cos(angle)
      const y = end.y - (end.radius + 2) * Math.sin(angle)
      ctx.beginPath()
      for (const offset of [-0.46, 0.46]) {
        ctx.moveTo(x, y)
        ctx.lineTo(x - 7 * Math.cos(angle + offset), y - 7 * Math.sin(angle + offset))
      }
      ctx.stroke()
    }
  }
  for (const { node: n, x, y, z, radius } of points) {
    const active = n.id === selected.value
    const dim = selected.value && !active && !near.has(n.id)
    ctx.globalAlpha = dim ? 0.17 : Math.min(1, 0.79 + z * 0.34)
    const fill = ctx.createRadialGradient(x - radius * 0.3, y - radius * 0.42, 0, x, y, radius)
    fill.addColorStop(0, '#efffff')
    fill.addColorStop(0.47, n.color)
    fill.addColorStop(1, n.color + '95')
    if (active || (n.degree >= 3 && !dim)) {
      ctx.shadowColor = n.color
      ctx.shadowBlur = active ? 21 : 10
    }
    ctx.fillStyle = fill
    ctx.beginPath()
    ctx.arc(x, y, radius, 0, 2 * Math.PI)
    ctx.fill()
    ctx.shadowBlur = 0
    if (active || n.degree >= 3) {
      ctx.strokeStyle = n.color + (active ? 'ff' : '5a')
      ctx.lineWidth = active ? 2 : 1
      ctx.beginPath()
      ctx.arc(x, y, radius + 4, 0, 2 * Math.PI)
      ctx.stroke()
    }
  }
  const taken = []
  const labelOrder = [...points].sort((a, b) => Number(b.node.id === selected.value) - Number(a.node.id === selected.value) ||
    b.node.degree - a.node.degree || b.z - a.z)
  ctx.font = '12px system-ui, sans-serif'
  ctx.textAlign = 'center'
  for (const { x, y, node: n, radius } of labelOrder) {
    if (selected.value && selected.value !== n.id && !near.has(n.id)) continue
    const name = n.name.length > 16 ? n.name.slice(0, 15) + '…' : n.name
    const top = y + radius + 16, half = ctx.measureText(name).width / 2
    if (x - half < 5 || x + half > width - 5 || top < 42 || top > height - 26) continue
    if (taken.some(l => Math.abs(l.y - top) < 18 && Math.abs(l.x - x) < half + l.half + 9)) continue
    taken.push({ x, y: top, half })
    ctx.globalAlpha = 1
    ctx.fillStyle = '#e1efff'
    ctx.shadowColor = '#060f26'
    ctx.shadowBlur = 6
    ctx.fillText(name, x, top)
    ctx.shadowBlur = 0
    if (taken.length >= 28) break
  }
  ctx.globalAlpha = 1
  if (spin.value && points.length) frame = requestAnimationFrame(draw)
}
function update() {
  cancelAnimationFrame(frame)
  if (!document.hidden) frame = requestAnimationFrame(draw)
}
watch(() => props.graph, graph => {
  scene.value = buildScene(graph)
  if (!scene.value.points.has(selected.value)) selected.value = ''
  update()
})
watch(reduced, next => { if (next === 'reduce') { spin.value = false; update() } })
onMounted(() => {
  observer = new ResizeObserver(resize)
  observer.observe(root.value)
  document.addEventListener('visibilitychange', update)
  resize()
})
onBeforeUnmount(() => { observer?.disconnect(); cancelAnimationFrame(frame); document.removeEventListener('visibilitychange', update) })
</script>

<style scoped lang="less">
.graph-space {
  display: block; height: 100%; min-height: 200px; min-width: 0; position: relative; overflow: hidden;
  border-radius: 14px; color: #d9eaff; isolation: isolate;
  background: radial-gradient(ellipse at 42% 35%, #1b3762, #101f40 56%, #0a142c);
  &::before { content: ''; position: absolute; inset: 0; background: radial-gradient(#849de634 1px, transparent 1px) 0 0 / 22px 22px; z-index: -1; }
  canvas { width: 100%; height: 100%; display: block; touch-action: none; cursor: grab; }
  canvas:active { cursor: grabbing; }
  .space-tools, select, .space-detail { position: absolute; border: 1px solid #ffffff30; background: #101b34e8; color: #e6efff; border-radius: 10px; }
  .space-tools { right: 12px; top: 12px; display: flex; padding: 3px; }
  button { background: none; border: none; color: inherit; display: flex; align-items: center; padding: 7px; cursor: pointer; border-radius: 7px; }
  button:hover { background: #ffffff1a; }
  select { max-width: 42%; font-size: 12px; top: 12px; left: 12px; height: 37px; padding: 0 8px; }
  .space-empty { position: absolute; inset: 45% 5% auto; display: grid; justify-items: center; gap: 7px; color: #c9d7f9; }
  .space-empty strong { font-size: 16px; }
  .legend { list-style: none; position: absolute; bottom: 15px; left: 15px; display: flex; gap: 10px; flex-wrap: wrap; padding: 0; margin: 0; max-width: 90%; font-size: 11px; }
  .legend li { display: flex; align-items: center; gap: 4px; max-width: 115px; overflow: hidden; white-space: nowrap; }
  i { width: 7px; height: 7px; border-radius: 50%; flex: none; }
  .space-detail { bottom: 12px; left: 12px; width: min(260px, 65%); padding: 12px; max-height: 45%; overflow: auto; font-size: 12px; overflow-wrap: anywhere; }
  .space-detail > button:first-child { float: right; }
  .space-detail span { display: block; color: #abc1ee; margin: 5px 0; }
  .space-detail button { font-size: 12px; text-align: left; }
  .limit { position: absolute; top: 55px; left: 14px; font-size: 11px; }
}
</style>
