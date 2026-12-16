<template>
  <div class="prompt-starters" role="group" aria-label="填入提问模板">
    <button
      v-for="item in starters"
      :key="item.name"
      type="button"
      :title="item.text"
      @click="$emit('choose', item.text)"
    >
      <component :is="item.icon" :size="16" aria-hidden="true" />
      {{ item.name }}
    </button>
  </div>
</template>

<script setup>
import { FileText, Network, ScanSearch, Table2 } from '@lucide/vue'

defineEmits(['choose'])

// 这里只描述用户意图，不绑定资源、提交消息或预设检索结果。
const starters = [
  { name: '提炼文档', icon: FileText, text: '请提炼这份文档的核心结论，列出关键数据和待确认的问题。' },
  { name: '梳理关系', icon: Network, text: '请从资料中提取实体和关系，按「实体 → 关系 → 实体」列出，并标明出处。' },
  { name: '对比资料', icon: Table2, text: '请用表格对比这些资料的共识与分歧，并指出还缺哪些证据。' },
  { name: '追溯来源', icon: ScanSearch, text: '请核对下面的说法，逐项引用原文；找不到依据的部分请单独列出。' }
]
</script>

<style scoped>
.prompt-starters {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 22px;
}

button {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  padding: 6px 14px;
  color: var(--gray-700);
  background: color-mix(in srgb, var(--gray-0) 86%, transparent);
  border: 1px solid var(--gray-200);
  border-radius: 20px;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

button :deep(svg) { color: var(--main-600); }
button:nth-child(2) :deep(svg) { color: var(--graph-purple); }
button:nth-child(3) :deep(svg) { color: var(--color-accent-700); }
button:nth-child(4) :deep(svg) { color: var(--graph-blue); }

button:hover,
button:focus-visible {
  border-color: var(--main-300);
  background: var(--main-30);
  color: var(--main-800);
}

@media (prefers-reduced-motion: no-preference) {
  button {
    transition: transform .2s var(--ease-out-graph), color .18s, border-color .18s, background .18s;
  }
  button:hover { transform: translateY(-2px); }
  button:active { transform: scale(.97); }
}

@media (max-width: 660px) {
  .prompt-starters { gap: 8px; margin-top: 16px; }
  button { padding-inline: 11px; font-size: 12px; }
}

@media (max-width: 480px) {
  .prompt-starters { display: grid; grid-template-columns: repeat(2, minmax(0, 132px)); }
  button { justify-content: center; min-height: 40px; }
}
</style>
