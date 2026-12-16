<template>
  <div ref="host" class="knowledge-flow" :class="{ 'on-night': night }">
    <canvas ref="canvas" aria-hidden="true"></canvas>
    <button
      v-if="canAnimate && !reduced && !engaged"
      type="button"
      class="motion-control"
      :aria-label="paused ? '播放图谱动效' : '暂停图谱动效'"
      :title="paused ? '播放图谱动效' : '暂停图谱动效'"
      @click="paused = !paused"
    >
      <Play v-if="paused" :size="13" aria-hidden="true" />
      <Pause v-else :size="13" aria-hidden="true" />
    </button>
  </div>
</template>

<script setup>
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { usePreferredReducedMotion, useDocumentVisibility, useIntersectionObserver } from '@vueuse/core'
import { Play, Pause } from '@lucide/vue'
import { useThemeStore } from '@/shared/model/theme'

const props = defineProps({ engaged: Boolean, night: Boolean })
const host = ref(null)
const canvas = ref(null)
const theme = useThemeStore()
const paused = ref(false)
const canAnimate = ref(false)
const visible = ref(true)
const active = ref(true)
const motion = usePreferredReducedMotion()
const reduced = computed(() => motion.value === 'reduce')
const visibility = useDocumentVisibility()
const tau = Math.PI * 2
let ctx
let sizeObserver
let frame
let width = 0
let height = 0
let radius = 0
let elapsed = 0
let lastTime = 0
let colors = []
let luminous = false
let targetX = 0
let targetY = 0
let tiltX = 0
let tiltY = 0

// 黄金角均匀采样一个球面。只在创建时求近邻，动画帧只做旋转与投影。
const count = props.night ? 222 : 110
const points = Array.from({ length: count }, (_, i) => {
  const y = 1 - (i + 0.5) * 2 / count
  const r = Math.sqrt(1 - y * y)
  const a = i * 2.399963
  return { x: r * Math.cos(a), y, z: r * Math.sin(a), u: 0, v: 0, depth: 0 }
})
const edges = []
for (let i = 0; i < count; i++) {
  const a = points[i]
  for (let j = i + 1; j < count; j++) {
    const b = points[j]
    if (a.x * b.x + a.y * b.y + a.z * b.z > 1 - 10 / count) edges.push([a, b])
  }
}

/** 从站点主题读颜色；登录页深底不随表单主题反转。 */
function palette() {
  luminous = props.night || theme.isDark
  const style = getComputedStyle(host.value)
  const names = luminous ? ['sky', 'laser', 'orchid', 'ice'] : ['indigo', 'blue', 'purple', 'cyan']
  colors = names.map((name) => style.getPropertyValue('--graph-' + name).trim())
}

/** 光点用两层同心圆绘制，不对整块画布执行模糊。 */
function dot(x, y, r, color, alpha, glow = false) {
  ctx.fillStyle = color
  if (glow) {
    ctx.globalAlpha = alpha * 0.16
    ctx.beginPath()
    ctx.arc(x, y, r * 2.7, 0, tau)
    ctx.fill()
  }
  ctx.globalAlpha = alpha
  ctx.beginPath()
  ctx.arc(x, y, r, 0, tau)
  ctx.fill()
}

/** 椭圆轨道上的光尾与卫星使用同一相位，输入时收束为静止构图。 */
function orbit(i) {
  const angle = [-0.31, 0.32, -0.81, 0.84][i] + tiltX * 0.1
  const rx = radius * [1.95, 1.53, 1.33, 1.26][i]
  const ry = radius * [0.43, 0.56, 0.68, 0.59][i]
  const a = [2.7, 0.18, 5.9, 3.65][i] + elapsed * (0.21 + i * 0.072)
  ctx.save()
  ctx.rotate(angle)
  ctx.strokeStyle = colors[i]
  ctx.lineWidth = 0.85
  ctx.globalAlpha = luminous ? 0.42 : 0.28
  ctx.beginPath()
  ctx.ellipse(0, 0, rx, ry, 0, 0, tau)
  ctx.stroke()
  for (let j = 0; j < 14; j++) {
    ctx.globalAlpha = (14 - j) / 18
    ctx.lineWidth = 1.6 - j * 0.08
    ctx.beginPath()
    ctx.ellipse(0, 0, rx, ry, 0, a - (j + 1) * 0.032, a - j * 0.032)
    ctx.stroke()
  }
  const x = rx * Math.cos(a)
  const y = ry * Math.sin(a)
  const r = Math.max(2.6, radius * 0.031)
  dot(x, y, r, colors[i], 1, true)
  if (luminous) dot(x, y, r * 0.5, colors[3], 1)
  dot(-x, -y, r * 0.62, colors[i], 0.83)
  ctx.restore()
}

/** 按景深区分远近的边和节点，图形只用几何数据，不读取业务图谱。 */
function draw() {
  if (!ctx || radius <= 0) return
  ctx.clearRect(0, 0, width, height)
  ctx.save()
  ctx.translate(width / 2 + tiltX * radius * 0.08, height / 2 + tiltY * radius * 0.06)
  const yaw = elapsed * 0.14 + tiltX * 0.32
  const pitch = 0.3 + Math.sin(elapsed * 0.41) * 0.095 + tiltY * 0.35
  const sx = Math.sin(yaw)
  const cx = Math.cos(yaw)
  const sy = Math.sin(pitch)
  const cy = Math.cos(pitch)
  const sky = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 1.22)
  sky.addColorStop(0, colors[0])
  sky.addColorStop(0.53, colors[1])
  sky.addColorStop(1, 'transparent')
  ctx.globalAlpha = luminous ? 0.16 : 0.085
  ctx.fillStyle = sky
  ctx.fillRect(-width, -height, width * 2, height * 2)
  if (props.night) {
    for (let i = 1; i < 180; i++) {
      const a = i * 2.4 + elapsed * 0.01
      const distance = radius * (1.06 + (i * 0.357 % 1) * 1.6)
      dot(Math.cos(a) * distance, Math.sin(a) * distance, 0.55 + i % 3 * 0.27,
        colors[i % 4], 0.44 + 0.3 * Math.sin(a + elapsed))
    }
  }
  for (const p of points) {
    const z = p.z * cx - p.x * sx
    p.depth = p.y * sy + z * cy
    p.u = (p.x * cx + p.z * sx) * radius
    p.v = (p.y * cy - z * sy) * radius
  }
  // 少量高亮在节点之间交接，远端线条保留深度，避免全图闪烁。
  ctx.lineWidth = radius > 112 ? 1.12 : 0.88
  for (const [a, b] of edges) {
    ctx.globalAlpha = (luminous ? 0.25 : 0.21) + (a.depth + b.depth) * 0.085
    ctx.strokeStyle = a.u < -radius * 0.24 ? colors[2] : colors[1]
    ctx.beginPath()
    ctx.moveTo(a.u, a.v)
    ctx.lineTo(b.u, b.v)
    ctx.stroke()
  }
  points.forEach((p, i) => {
    const emphasis = i % 11 === 0
    const scale = (1 + p.depth) / 2
    const r = (0.8 + scale * 1.45) * (emphasis ? 1.68 : 0.84)
    dot(p.u, p.v, r, colors[i % 4], 0.36 + 0.64 * scale, emphasis)
  })
  for (let i = 0; i < edges.length; i += 21) {
    const [a, b] = edges[i]
    const progress = (elapsed * 0.61 + i * 0.123) % 1
    const alpha = Math.sin(progress * Math.PI) * (0.68 + a.depth * 0.27)
    dot(a.u + (b.u - a.u) * progress, a.v + (b.v - a.v) * progress,
      1.55, colors[i % 4], alpha, true)
  }
  for (let i = 0; i < 4; i++) orbit(i)
  ctx.restore()
}

/** 控制到约 30 帧，输入、减少动态效果、失活与不可见时均不轮询。 */
function tick(time) {
  frame = requestAnimationFrame(tick)
  if (time - lastTime < 32) return
  elapsed += Math.min(64, time - lastTime) / 1000
  lastTime = time
  tiltX += (targetX - tiltX) * 0.09
  tiltY += (targetY - tiltY) * 0.09
  draw()
}

function sync() {
  if (frame != null) cancelAnimationFrame(frame)
  frame = null
  if (!ctx || !active.value || !visible.value || visibility.value !== 'visible') return
  palette()
  draw()
  if (paused.value || reduced.value || props.engaged || !radius) return
  lastTime = performance.now()
  frame = requestAnimationFrame(tick)
}

function resize() {
  if (!host.value || !canvas.value || !ctx) return
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  width = host.value.clientWidth
  height = host.value.clientHeight
  radius = Math.min(width / (props.night ? 3.18 : 4.25), height / 2.58)
  canvas.value.width = Math.round(width * ratio)
  canvas.value.height = Math.round(height * ratio)
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
  sync()
}

function track(e) {
  if (frame == null || e.pointerType === 'touch') return
  targetX = e.clientX / window.innerWidth * 2 - 1
  targetY = e.clientY / window.innerHeight * 2 - 1
}

useIntersectionObserver(host, ([entry]) => { visible.value = entry.isIntersecting })
watch([paused, active, reduced, visible, visibility, () => theme.isDark, () => props.engaged], sync, { flush: 'post' })
onMounted(() => {
  ctx = canvas.value.getContext('2d')
  if (!ctx) return
  canAnimate.value = true
  sizeObserver = new ResizeObserver(resize)
  sizeObserver.observe(host.value)
  window.addEventListener('pointermove', track, { passive: true })
  resize()
})
onActivated(() => { active.value = true })
onDeactivated(() => { active.value = false })
onBeforeUnmount(() => {
  if (frame != null) cancelAnimationFrame(frame)
  window.removeEventListener('pointermove', track)
  sizeObserver?.disconnect()
  ctx = null
})
</script>

<style scoped>
.knowledge-flow {
  position: relative;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
canvas {
  display: block;
  width: 100%;
  height: 100%;
}
.motion-control {
  pointer-events: auto;
  position: absolute;
  bottom: 8%;
  right: 6%;
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--gray-200);
  color: var(--gray-600);
  background: color-mix(in srgb, var(--gray-0) 75%, transparent);
  cursor: pointer;
}
.on-night .motion-control {
  color: var(--graph-ice);
  border-color: color-mix(in srgb, var(--graph-ice) 25%, transparent);
  background: transparent;
}
.motion-control:hover,
.motion-control:focus-visible {
  border-color: currentColor;
}
</style>
