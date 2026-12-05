<script setup lang="ts">
import { FONTS, PRESET_COLORS, PRESET_FONTS, THEME_PRESETS, type ThemePreset, type ThemeSpec } from '#shared/theme'

/** 主題設定：preset、顏色、字體、封面、密度、自訂 CSS。v-model 是 ThemeSpec。 */
const theme = defineModel<ThemeSpec>({ required: true })
const props = defineProps<{ eventId?: number, idBase: string }>()

const set = <K extends keyof ThemeSpec>(key: K, value: ThemeSpec[K] | '' | undefined) => {
  const next = { ...theme.value }
  if (value === '' || value === undefined) delete next[key]
  else next[key] = value as ThemeSpec[K]
  theme.value = next
}
function pick(preset: ThemePreset) {
  // 換 preset 時，顏色與字體回到該 preset 的預設，其餘保留
  const { accent: _a, paper: _p, ink: _i, displayFont: _d, bodyFont: _b, ...rest } = theme.value
  theme.value = { ...rest, preset }
}
const colors = computed(() => PRESET_COLORS[theme.value.preset])
const fonts = computed(() => PRESET_FONTS[theme.value.preset])

const uploading = ref(false)
const uploadError = ref('')
async function uploadCover(e: Event) {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  uploading.value = true
  uploadError.value = ''
  try {
    const body = new FormData()
    body.append('file', file)
    if (props.eventId) body.append('eventId', String(props.eventId))
    const res = await $fetch<{ id: string }>('/api/admin/assets', { method: 'POST', body })
    set('cover', res.id)
  } catch (err) { uploadError.value = errorText(err, '上傳失敗') } finally {
    uploading.value = false
    input.value = ''
  }
}
const showCss = ref(Boolean(theme.value.css))
</script>

<template>
  <div class="tp">
    <fieldset class="tp__presets">
      <legend class="adm-label">風格</legend>
      <label v-for="(p, k) in THEME_PRESETS" :key="k" class="preset" :class="{ 'preset--on': theme.preset === k }">
        <input class="sr-only" type="radio" :name="`${idBase}-preset`" :checked="theme.preset === k" @change="pick(k)">
        <span class="preset__swatch" :style="{ background: PRESET_COLORS[k].paper, color: PRESET_COLORS[k].ink, borderColor: PRESET_COLORS[k].ink }" aria-hidden="true">
          <span :style="{ fontFamily: FONTS[PRESET_FONTS[k][0]].family }">題</span>
          <i :style="{ background: PRESET_COLORS[k].accent }" />
        </span>
        <span class="preset__text"><b>{{ p.label }}</b><small>{{ p.description }}</small></span>
      </label>
    </fieldset>

    <div class="adm-grid tp__row">
      <label class="adm-label">深淺色
        <select class="adm-input" :value="theme.scheme ?? 'auto'" @change="set('scheme', ($event.target as HTMLSelectElement).value === 'auto' ? undefined : ($event.target as HTMLSelectElement).value as 'light')">
          <option value="auto">跟著裝置</option>
          <option value="light">固定淺色</option>
          <option value="dark">固定深色</option>
        </select>
      </label>
      <label class="adm-label">版面密度
        <select class="adm-input" :value="theme.density ?? 'comfortable'" @change="set('density', ($event.target as HTMLSelectElement).value === 'comfortable' ? undefined : 'compact')">
          <option value="comfortable">寬鬆</option>
          <option value="compact">緊湊</option>
        </select>
      </label>
      <label class="adm-label">標題字體
        <select class="adm-input" :value="theme.displayFont ?? ''" @change="set('displayFont', ($event.target as HTMLSelectElement).value as never)">
          <option value="">預設（{{ FONTS[fonts[0]].label }}）</option>
          <option v-for="(f, k) in FONTS" :key="k" :value="k">{{ f.label }}</option>
        </select>
      </label>
      <label class="adm-label">內文字體
        <select class="adm-input" :value="theme.bodyFont ?? ''" @change="set('bodyFont', ($event.target as HTMLSelectElement).value as never)">
          <option value="">預設（{{ FONTS[fonts[1]].label }}）</option>
          <option v-for="(f, k) in FONTS" :key="k" :value="k">{{ f.label }}</option>
        </select>
      </label>
    </div>

    <div class="tp__colors">
      <div v-for="c in ([['accent', '重點色'], ['paper', '紙色'], ['ink', '文字色']] as const)" :key="c[0]" class="color">
        <label class="adm-label adm-label--row">
          <input type="color" class="color__input" :value="theme[c[0]] ?? colors[c[0]]" @input="set(c[0], ($event.target as HTMLInputElement).value)">
          {{ c[1] }}
        </label>
        <button v-if="theme[c[0]]" type="button" class="btn btn--ghost btn--sm" @click="set(c[0], undefined)">用預設</button>
        <span v-else class="adm-muted">預設</span>
      </div>
    </div>

    <div class="tp__cover">
      <div v-if="theme.cover" class="cover">
        <img :src="`/api/assets/${theme.cover}`" alt="">
        <div class="cover__meta">
          <label class="adm-label">封面替代文字<input class="adm-input" :value="theme.coverAlt ?? ''" maxlength="200" placeholder="描述圖片內容，給看不到圖的人" @input="set('coverAlt', ($event.target as HTMLInputElement).value)"></label>
          <button type="button" class="btn btn--ghost btn--sm" @click="set('cover', undefined); set('coverAlt', undefined)">移除封面</button>
        </div>
      </div>
      <label v-else class="btn btn--sm cover__pick">
        <input class="sr-only" type="file" accept="image/png,image/jpeg,image/gif,image/webp" :disabled="uploading" @change="uploadCover">
        {{ uploading ? '上傳中…' : '上傳封面圖' }}
      </label>
      <p v-if="uploadError" class="adm-err" role="alert">{{ uploadError }}</p>
    </div>

    <div class="tp__css">
      <button type="button" class="btn btn--ghost btn--sm" :aria-expanded="showCss" @click="showCss = !showCss">{{ showCss ? '收起自訂 CSS' : '自訂 CSS…' }}</button>
      <label v-if="showCss" class="adm-label">自訂 CSS
        <textarea class="adm-input adm-input--code" :value="theme.css ?? ''" spellcheck="false" placeholder=".gq-card { border-radius: 16px; }" @change="set('css', ($event.target as HTMLTextAreaElement).value.trim())" />
        <small>只會作用在這個表單裡。可以用 .gq-form、.gq-head、.gq-section、.gq-card、.gq-field、.gq-submit，以及 --paper、--ink、--red 等變數。不能用 @import、@font-face 或外部網址。</small>
      </label>
    </div>
  </div>
</template>

<style scoped>
.tp { display: grid; gap: 18px; }
.tp__presets { border: 0; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; }
.tp__presets legend { margin-bottom: 8px; }
.preset { display: flex; gap: .7rem; align-items: flex-start; padding: .6rem; border: 1.5px solid var(--rule); border-radius: 4px; cursor: pointer; }
.preset:hover { border-color: var(--ink); }
.preset--on { border-color: var(--red); box-shadow: inset 0 0 0 1px var(--red); background: var(--red-wash); }
.preset:has(input:focus-visible) { box-shadow: var(--focus); }
.preset__swatch { position: relative; flex: none; width: 52px; height: 52px; border: 1.5px solid; border-radius: 4px; display: grid; place-items: center; font-weight: 900; font-size: 1.3rem; overflow: hidden; }
.preset__swatch i { position: absolute; left: 0; right: 0; bottom: 0; height: 7px; }
.preset__text { display: flex; flex-direction: column; line-height: 1.45; }
.preset__text small { color: var(--pencil); font-size: .78rem; }
.tp__colors { display: flex; flex-wrap: wrap; gap: .6rem 1.6rem; }
.color { display: flex; align-items: center; gap: .5rem; }
.color__input { width: 40px; height: 40px; padding: 0; border: 1.5px solid var(--ink); border-radius: 4px; background: none; cursor: pointer; }
.cover { display: flex; gap: 1rem; flex-wrap: wrap; align-items: flex-start; }
.cover img { width: 200px; max-height: 120px; object-fit: cover; border: 1px solid var(--rule); }
.cover__meta { flex: 1 1 240px; display: grid; gap: .5rem; justify-items: start; }
.cover__pick { cursor: pointer; }
.cover__pick:has(input:focus-visible) { box-shadow: var(--focus); }
</style>
