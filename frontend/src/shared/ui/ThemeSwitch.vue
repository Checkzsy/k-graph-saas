<template>
  <button
    type="button"
    class="theme-toggle lucide-icon-btn"
    :aria-label="'切换主题，当前' + theme.themeLabel"
    :title="'当前' + theme.themeLabel + '，点击切换主题'"
    @click="theme.toggleTheme()"
  >
    <component :is="icons[theme.themeMode]" :size="17" aria-hidden="true" />
  </button>
</template>

<script setup>
import { Monitor, Moon, Sun } from '@lucide/vue'
import { useThemeStore } from '@/shared/model/theme'

const theme = useThemeStore()
const icons = { light: Sun, dark: Moon, auto: Monitor }
</script>

<style scoped>
.theme-toggle {
  width: 36px;
  height: 36px;
  border-radius: 50%;
  border: 1px solid var(--gray-200);
  color: var(--gray-700);
  background: var(--gray-0);
  cursor: pointer;
}
.theme-toggle:hover,
.theme-toggle:focus-visible {
  color: var(--main-700);
  background: var(--main-50);
  border-color: var(--main-200);
}
@media (prefers-reduced-motion: no-preference) {
  .theme-toggle :deep(svg) {
    animation: turn-light 380ms var(--ease-out-graph);
  }
  @keyframes turn-light {
    from { transform: rotate(-45deg) scale(.75); }
    to { transform: none; }
  }
}
</style>
