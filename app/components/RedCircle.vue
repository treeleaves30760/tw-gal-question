<script setup lang="ts">
/** 老師用紅筆隨手圈起來的橢圓。每個實例的筆畫略有不同，看起來才像手畫。 */
const props = withDefaults(defineProps<{ draw?: boolean, seed?: number, tight?: boolean }>(), { draw: true, seed: 1, tight: false })
const paths = [
  'M8 32C6 16 34 5 62 6c26 1 34 12 33 24-1 15-25 24-50 23C21 52 5 43 9 27c3-11 18-19 36-21',
  'M10 28C11 13 37 6 60 7c25 1 35 13 33 25-2 13-26 21-49 20C20 51 6 40 9 26 12 14 30 8 50 7',
  'M7 30C8 15 33 4 61 5c24 1 35 14 33 26-2 14-27 22-50 21C19 51 4 41 8 27c4-12 22-18 40-19'
]
const d = computed(() => paths[Math.abs(props.seed) % paths.length])
</script>

<template>
  <span class="rc" :class="{ 'rc--tight': tight }">
    <slot />
    <svg class="rc__svg" :class="{ 'rc__svg--draw': draw }" viewBox="0 0 100 58" preserveAspectRatio="none" aria-hidden="true">
      <path :d="d" pathLength="1" />
    </svg>
  </span>
</template>

<style scoped>
.rc { position: relative; display: inline-block; isolation: isolate; }
.rc__svg {
  position: absolute; inset: -38% -26%; width: 152%; height: 176%;
  pointer-events: none; overflow: visible; z-index: -1;
}
.rc--tight .rc__svg { inset: -30% -18%; width: 136%; height: 160%; }
.rc__svg path {
  fill: none; stroke: var(--red); stroke-width: 2.4; stroke-linecap: round;
  vector-effect: non-scaling-stroke; stroke-dasharray: 1; stroke-dashoffset: 0;
}
.rc__svg--draw path { animation: rc-draw .55s var(--ease) both; }
@keyframes rc-draw { from { stroke-dashoffset: 1; } to { stroke-dashoffset: 0; } }
</style>
