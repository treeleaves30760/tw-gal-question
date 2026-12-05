<script setup lang="ts">
import { isBlock, type Answers, type FormField, type FormGroup, type FormSchema } from '#shared/schema'
import { ITEM_STATUSES } from '#shared/status'
import type { ApiFile, ApiItem } from '~/utils/workbook'
import { formatTime } from '~/utils/workbook'

/** 單列展開：題目、答案、註解這種長文字，在格子裡看不完，這裡完整攤開並可修改 */
const props = defineProps<{ item: ApiItem, schema: FormSchema, group: FormGroup, files: ApiFile[], position: string, hasPrev: boolean, hasNext: boolean }>()
const editable = (fields: FormField[]) => fields.filter(f => !isBlock(f) && f.type !== 'file')
const fileFields = computed(() => [...props.schema.respondent, ...props.group.fields].filter(f => f.type === 'file'))
const filesOf = (f: FormField) => {
  const ids = [...(Array.isArray(props.item.data[f.key]) ? props.item.data[f.key] as string[] : []), ...(Array.isArray(props.item.respondent[f.key]) ? props.item.respondent[f.key] as string[] : [])]
  return props.files.filter(x => ids.includes(x.id))
}
const emit = defineEmits<{
  close: []
  prev: []
  next: []
  save: [patch: { status?: string, note?: string, answers?: Answers, respondent?: Answers }]
}>()

const answers = ref<Answers>({})
const respondent = ref<Answers>({})
const note = ref('')
const errors = ref<Record<string, string>>({})
const panel = ref<HTMLElement | null>(null)

watch(() => props.item, (item) => {
  answers.value = structuredClone(toRaw(item.data))
  respondent.value = structuredClone(toRaw(item.respondent))
  note.value = item.note
}, { immediate: true })

const dirty = computed(() =>
  JSON.stringify(answers.value) !== JSON.stringify(props.item.data)
  || JSON.stringify(respondent.value) !== JSON.stringify(props.item.respondent)
  || note.value !== props.item.note)

function save() {
  const patch: { note?: string, answers?: Answers, respondent?: Answers } = {}
  if (JSON.stringify(answers.value) !== JSON.stringify(props.item.data)) patch.answers = answers.value
  if (JSON.stringify(respondent.value) !== JSON.stringify(props.item.respondent)) patch.respondent = respondent.value
  if (note.value !== props.item.note) patch.note = note.value
  emit('save', patch)
}
function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); emit('close') }
  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && dirty.value) { e.preventDefault(); save() }
}
onMounted(() => nextTick(() => panel.value?.focus()))
</script>

<template>
  <aside ref="panel" class="drawer paper-grain" role="dialog" aria-modal="false" :aria-label="`第 ${position} 列詳細內容`" tabindex="-1" @keydown="onKey">
    <header class="drawer__head">
      <div>
        <p class="drawer__pos">{{ group.title }}．第 {{ position }} 列．編號 {{ item.id }}</p>
        <p class="drawer__time">{{ formatTime(item.createdAt) }} 投稿<template v-if="item.updatedBy">，{{ item.updatedBy }} 最後修改</template></p>
      </div>
      <div class="drawer__nav">
        <button type="button" class="btn btn--ghost btn--sm" :disabled="!hasPrev" aria-label="上一列" @click="emit('prev')">↑</button>
        <button type="button" class="btn btn--ghost btn--sm" :disabled="!hasNext" aria-label="下一列" @click="emit('next')">↓</button>
        <button type="button" class="btn btn--ghost btn--sm" aria-label="關閉" @click="emit('close')">✕</button>
      </div>
    </header>

    <div class="drawer__status" role="group" aria-label="審稿狀態">
      <button
        v-for="s in ITEM_STATUSES"
        :key="s.value"
        type="button"
        class="pill"
        :class="[`pill--${s.tone}`, { 'pill--on': item.status === s.value }]"
        :aria-pressed="item.status === s.value"
        @click="emit('save', { status: s.value })"
      >
        {{ s.label }}
      </button>
    </div>

    <div class="drawer__body">
      <div class="drawer__fields">
        <FieldInput v-for="f in editable(schema.respondent)" :key="f.key" :field="{ ...f, required: false }" :answers="respondent" path="respondent" :errors="errors" :id-base="`d-r-${item.id}`" />
        <FieldInput v-for="f in editable(group.fields)" :key="f.key" :field="{ ...f, required: false }" :answers="answers" :path="`d`" :errors="errors" :id-base="`d-${item.id}`" />
      </div>
      <div v-for="f in fileFields" :key="f.key" class="drawer__files">
        <p class="drawer__files-label">{{ f.label }}</p>
        <ul v-if="filesOf(f).length">
          <li v-for="x in filesOf(f)" :key="x.id">
            <a :href="`/api/admin/uploads/${x.id}`" target="_blank" rel="noopener">
              <img v-if="x.mime.startsWith('image/')" :src="`/api/admin/uploads/${x.id}`" alt="" loading="lazy">
              <span>{{ x.name }}</span>
            </a>
          </li>
        </ul>
        <p v-else class="drawer__hint">沒有上傳</p>
      </div>
      <label class="drawer__note">
        <span>主辦備註（不會公開）</span>
        <textarea v-model="note" rows="3" placeholder="例：答案有爭議，先問出題者" />
      </label>
    </div>

    <footer class="drawer__foot">
      <span class="drawer__hint">⌘／Ctrl + Enter 儲存，Esc 關閉</span>
      <button type="button" class="btn btn--red btn--sm" :disabled="!dirty" @click="save">儲存修改</button>
    </footer>
  </aside>
</template>

<style scoped>
.drawer {
  position: fixed; top: 52px; right: 0; bottom: 0; z-index: 40; width: min(560px, 100vw);
  display: flex; flex-direction: column; border-left: 1.5px solid var(--ink);
  box-shadow: -24px 0 48px -28px rgba(0,0,0,.45); outline: none;
  animation: slide .25s var(--ease) both;
}
@keyframes slide { from { transform: translateX(24px); opacity: 0; } }
.drawer__head { display: flex; justify-content: space-between; gap: 1rem; padding: 16px 20px 12px; border-bottom: 1px solid var(--rule); }
.drawer__pos { font-family: var(--serif); font-weight: 900; }
.drawer__time { font-size: .8rem; color: var(--pencil); }
.drawer__nav { display: flex; gap: .2rem; align-items: flex-start; }
.drawer__status { display: flex; flex-wrap: wrap; gap: .4rem; padding: 12px 20px; border-bottom: 1px solid var(--rule); }
.pill { min-height: 36px; padding: 0 .85rem; border-radius: 999px; border: 1.5px solid var(--rule); background: transparent; font-size: .88rem; font-weight: 500; cursor: pointer; }
.pill:hover { border-color: var(--ink); }
.pill--on { border-color: var(--ink); background: var(--ink); color: var(--paper); font-weight: 700; }
.pill--on.pill--green { background: var(--ok); border-color: var(--ok); color: var(--paper); }
.pill--on.pill--red { background: var(--red); border-color: var(--red); color: var(--on-red); }
.drawer__body { flex: 1; overflow: auto; padding: 18px 20px 28px; }
.drawer__fields { display: grid; grid-template-columns: 1fr 1fr; gap: 18px 20px; }
.drawer__files { margin-top: 18px; }
.drawer__files-label { font-weight: 700; font-size: .95rem; margin-bottom: .4rem; }
.drawer__files ul { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: .6rem; }
.drawer__files a { display: flex; flex-direction: column; gap: .3rem; font-size: .82rem; overflow-wrap: anywhere; }
.drawer__files img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border: 1px solid var(--rule); }
.drawer__note { display: flex; flex-direction: column; gap: .35rem; margin-top: 24px; padding-top: 18px; border-top: 1px dashed var(--rule); font-weight: 700; font-size: .92rem; }
.drawer__note textarea { border: 1.5px solid var(--ink); background: var(--field); padding: .5rem .7rem; font-weight: 400; resize: vertical; }
.drawer__foot { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 12px 20px; border-top: 1.5px solid var(--ink); }
.drawer__hint { font-size: .78rem; color: var(--pencil); }
@media (max-width: 560px) { .drawer__hint { display: none; } .drawer__fields { grid-template-columns: 1fr; } }
</style>
