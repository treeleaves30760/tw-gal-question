<script setup lang="ts">
import { visibleFields, type Answers, type FormField } from '#shared/schema'
import { THEME_PRESETS as PRESETS, PRESET_COLORS, fontHref, type ThemePreset as PresetKey } from '#shared/theme'
import { FormulaEngine } from '#shared/sheet'

interface HomeEvent {
  slug: string
  title: string
  summary: string
  status: 'live' | 'archived'
  forms: { slug: string, title: string, accepting: boolean, closesAt: string | null }[]
}
const { data, error } = await useFetch<{ events: HomeEvent[] }>('/api/home', { key: 'home' })

const description = 'Gal同好會的徵集平台：開活動、做表單，丟出網址，大家不用登入就能填；收回來的答案直接進試算表審稿、寫公式、看統計。'
useHead({
  title: 'Gal同好會徵集平台｜出一張卷，收一疊答案',
  meta: [{ name: 'description', content: description }, { property: 'og:description', content: description }],
  // 示範區要同時顯示四種紙，字體一次載齊
  link: [
    { rel: 'stylesheet', href: fontHref({ preset: 'exam' }), key: 'home-font-exam' },
    { rel: 'stylesheet', href: fontHref({ preset: 'letter' }), key: 'home-font-letter' }
  ]
})

const live = computed(() => data.value?.events.filter(e => e.status === 'live') ?? [])
const past = computed(() => data.value?.events.filter(e => e.status === 'archived') ?? [])
const openForms = computed(() => live.value.flatMap(e => e.forms.filter(f => f.accepting).map(f => ({ ...f, event: e }))))

const deadline = (iso: string | null) => {
  if (!iso) return '沒有截止日'
  const d = new Date(iso)
  return `${d.getMonth() + 1} 月 ${d.getDate()} 日截止`
}

/* ───── 一、同一份表單，四種紙 ───── */
const ORDER: PresetKey[] = ['exam', 'letter', 'minimal', 'night']
const active = ref<PresetKey>('exam')
const demoFields: FormField[] = [
  { key: 'score', label: '這次聚會幾顆星？', type: 'rating', max: 5, required: true },
  {
    key: 'again', label: '下次還會來嗎', type: 'radio', required: true,
    options: [{ value: 'yes', label: '會' }, { value: 'maybe', label: '看情況' }, { value: 'no', label: '不會' }]
  },
  { key: 'why', label: '差在哪裡？', type: 'textarea', placeholder: '場地、時間、題目難度……', showIf: { field: 'again', op: 'in', value: ['maybe', 'no'] } }
]
const demoAnswers = reactive<Answers>({ score: '4', again: '', why: '' })
const demoVisible = computed(() => demoFields.filter(f => visibleFields(demoFields, demoAnswers).has(f.key)))
const noErrors = {}
/** 疊在後面的紙：依照跟目前這張的距離往右上錯開 */
const depth = (p: PresetKey) => (ORDER.indexOf(p) - ORDER.indexOf(active.value) + ORDER.length) % ORDER.length
function onTabKey(e: KeyboardEvent) {
  const i = ORDER.indexOf(active.value)
  const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? ORDER.length - 1 : null
  if (next === null) return
  e.preventDefault()
  active.value = ORDER[(next + ORDER.length) % ORDER.length]!
  nextTick(() => document.getElementById(`tab-${active.value}`)?.focus())
}

/* ───── 二、改考卷：真的公式引擎 ───── */
const STATUSES = ['待審', '採用', '保留', '不採用']
const rows = reactive([
  { who: '小橘', work: 'サクラノ詩', status: '採用' },
  { who: '阿明', work: 'CLANNAD', status: '待審' },
  { who: '小橘', work: '千恋＊万花', status: '保留' },
  { who: '夜貓', work: 'WHITE ALBUM2', status: '採用' }
])
const FORMULAS = [
  { label: '採用', formula: '=COUNTIF(C2:C5,"採用")' },
  { label: '小橘出了', formula: '=COUNTIF(A2:A5,"小橘")&" 題"' },
  { label: '採用率', formula: '=TEXT(COUNTIF(C2:C5,"採用")/COUNTA(B2:B5),"0%")' }
]
const results = computed(() => {
  const engine = new FormulaEngine()
  const sheet = engine.addSheet('題目', [['出題人', '作品', '狀態'], ...rows.map(r => [r.who, r.work, r.status])])
  return FORMULAS.map((f, i) => {
    const addr = { sheet, row: i + 1, col: 4 }
    engine.setCellContents(addr, f.formula)
    return String(engine.getCellValue(addr) ?? '')
  })
})
const pickedFormula = ref(0)
const changed = ref(false)
watch(() => rows.map(r => r.status).join(), () => { changed.value = true; setTimeout(() => { changed.value = false }, 700) })

const year = new Date().getFullYear()
</script>

<template>
  <div class="land">
    <!-- 卷頭 -->
    <header class="sheet sheet--hero paper-grain">
      <p class="hero__kicker">Gal同好會・徵集平台</p>
      <h1 class="hero__title">
        <span class="hero__line">出一張卷，</span>
        <span class="hero__line">收一疊答案。</span>
      </h1>

      <table class="hero__table">
        <caption class="sr-only">這個平台是做什麼的</caption>
        <tbody>
          <tr>
            <th scope="row">用途</th>
            <td>題目徵集、活動報名、會後問卷、同人投稿</td>
            <td rowspan="3" class="hero__score">
              <span class="hero__score-label">收件中</span>
              <RedCircle :seed="2" tight class="hero__circle"><span class="hero__score-num">{{ openForms.length }}</span></RedCircle>
              <span class="sr-only">份表單</span>
            </td>
          </tr>
          <tr>
            <th scope="row">填表</th>
            <td>不用登入，手機打開就能填，寫到一半不會掉</td>
          </tr>
          <tr>
            <th scope="row">主辦</th>
            <td>答案直接進試算表：審稿、寫公式、看統計</td>
          </tr>
        </tbody>
      </table>

      <section class="now" aria-labelledby="now-h">
        <h2 id="now-h" class="now__h">現在可以填</h2>
        <p v-if="error" class="now__empty">暫時讀不到活動列表，請稍後重新整理。</p>
        <ol v-else-if="openForms.length" class="now__list">
          <li v-for="f in openForms" :key="`${f.event.slug}/${f.slug}`">
            <NuxtLink :to="`/${f.event.slug}/${f.slug}`" class="now__link">
              <span class="now__event">{{ f.event.title }}</span>
              <span class="now__title">{{ f.title }}</span>
              <span class="now__due">{{ deadline(f.closesAt) }}</span>
              <span class="now__go" aria-hidden="true">去填寫</span>
            </NuxtLink>
          </li>
        </ol>
        <p v-else class="now__empty">目前沒有開放中的表單。下一次徵集開跑時，會出現在這裡。</p>
      </section>
    </header>

    <!-- 一、四種紙 -->
    <section class="part part--paper" aria-labelledby="p1">
      <div class="part__text">
        <h2 id="p1" class="part__h"><span class="part__no">一、</span><span class="nb">同一份表單，</span><span class="nb">換一種紙</span></h2>
        <p class="part__lede">每個活動、每份表單都可以有自己的長相。挑一種紙，再調顏色、字體、封面，進階一點可以寫自己的 CSS——只會作用在那一份表單上。</p>
        <div class="tabs" role="tablist" aria-label="表單風格" @keydown="onTabKey">
          <button
            v-for="p in ORDER"
            :id="`tab-${p}`"
            :key="p"
            type="button"
            role="tab"
            class="tab"
            :aria-selected="active === p"
            :tabindex="active === p ? 0 : -1"
            aria-controls="paper-stack"
            @click="active = p"
          >
            <span class="tab__swatch" aria-hidden="true" :style="{ '--sw-paper': PRESET_COLORS[p].paper, '--sw-accent': PRESET_COLORS[p].accent }" />
            <span class="tab__name">{{ PRESETS[p].label }}</span>
          </button>
        </div>
        <p class="tab__desc" aria-live="polite">{{ PRESETS[active].description }}</p>
        <p class="part__hint">四張紙是同一份表單：在任何一張填答，其他三張也會跟著變。選「不會」看看條件題。</p>
      </div>

      <div id="paper-stack" class="stack" role="tabpanel" :aria-labelledby="`tab-${active}`">
        <div
          v-for="p in ORDER"
          :key="p"
          class="gq-theme stack__sheet"
          :data-preset="p"
          :style="{ '--d': depth(p) }"
          :inert="active !== p"
          :aria-hidden="active !== p ? 'true' : undefined"
        >
          <div class="gq-form demo paper-grain">
            <div class="demo__head gq-head">
              <p class="demo__kicker">春季聚會</p>
              <p class="demo__title">會後回饋</p>
            </div>
            <div class="demo__card gq-single">
              <TransitionGroup name="demo-field">
                <FieldInput
                  v-for="f in demoVisible"
                  :key="f.key"
                  :field="f"
                  :answers="demoAnswers"
                  path="demo"
                  :errors="noErrors"
                  :id-base="`demo-${p}`"
                />
              </TransitionGroup>
            </div>
            <div class="demo__submit"><span class="demo__btn">送出回饋</span></div>
          </div>
        </div>
      </div>
    </section>

    <!-- 二、流程 -->
    <section class="part part--flow" aria-labelledby="p2">
      <h2 id="p2" class="part__h"><span class="part__no">二、</span>從發卷到改卷</h2>
      <ol class="flow">
        <li class="flow__step">
          <h3 class="flow__h"><span class="flow__n" aria-hidden="true">1</span>開活動</h3>
          <p>每個活動有自己的網址，底下可以放好幾份表單：報名一份、出題一份、會後回饋再一份，各自開關收件、設截止時間。</p>
          <p class="flow__eg"><code>/huangjuan-2027/questions</code></p>
        </li>
        <li class="flow__step">
          <h3 class="flow__h"><span class="flow__n" aria-hidden="true">2</span>出題目</h3>
          <p>簡答、單選、評分、日期、上傳圖片……十多種題型。「選了不會才問原因」這種條件也能設。可以讓人一次交一份，也可以一直加題。</p>
        </li>
        <li class="flow__step">
          <h3 class="flow__h"><span class="flow__n" aria-hidden="true">3</span>發網址</h3>
          <p>丟到群組就好。填的人不用註冊，草稿自動存在自己的瀏覽器，送出失敗內容也還在，可以一鍵複製成文字。</p>
        </li>
        <li class="flow__step">
          <h3 class="flow__h"><span class="flow__n" aria-hidden="true">4</span>改考卷</h3>
          <p>回應直接進試算表。標採用、保留、不採用，公式寫法跟 Google 試算表一樣，每一題的統計也自動畫好。</p>
        </li>
      </ol>

      <figure class="mini" aria-labelledby="mini-cap">
        <figcaption id="mini-cap" class="mini__cap">
          <b>試試看：</b>把狀態改一改，下面的公式會跟著重算。這就是後台用的公式引擎。
        </figcaption>
        <div class="mini__fbar" aria-live="polite">
          <span class="mini__addr" aria-hidden="true">E{{ pickedFormula + 2 }}</span>
          <code class="mini__formula">{{ FORMULAS[pickedFormula]!.formula }}</code>
        </div>
        <div class="mini__grid">
          <table class="mini__table">
            <thead>
              <tr><th scope="col" class="mini__corner" /><th scope="col">A 出題人</th><th scope="col">B 作品</th><th scope="col">C 狀態</th></tr>
            </thead>
            <tbody>
              <tr v-for="(r, i) in rows" :key="i">
                <th scope="row" class="mini__rn">{{ i + 2 }}</th>
                <td>{{ r.who }}</td>
                <td>{{ r.work }}</td>
                <td class="mini__status" :data-s="r.status">
                  <select v-model="r.status" :aria-label="`${r.work} 的狀態`">
                    <option v-for="s in STATUSES" :key="s">{{ s }}</option>
                  </select>
                </td>
              </tr>
            </tbody>
          </table>
          <dl class="mini__calc" :class="{ 'mini__calc--flash': changed }">
            <div
              v-for="(f, i) in FORMULAS"
              :key="f.label"
              class="mini__res"
              :class="{ 'mini__res--on': pickedFormula === i }"
              @mouseenter="pickedFormula = i"
              @focusin="pickedFormula = i"
            >
              <dt>{{ f.label }}</dt>
              <dd><button type="button" class="mini__val" :aria-label="`${f.label}：${results[i]}，公式 ${f.formula}`" @click="pickedFormula = i">{{ results[i] }}</button></dd>
            </div>
          </dl>
        </div>
      </figure>
    </section>

    <!-- 三、AI -->
    <section class="part part--ai" aria-labelledby="p3">
      <div class="part__text">
        <h2 id="p3" class="part__h"><span class="part__no">三、</span><span class="nb">懶得拉欄位，</span><span class="nb">就交給 AI 助手</span></h2>
        <p class="part__lede">主辦可以在後台發一把 API token，讓 Claude 這類 AI 助手幫你做表單。它會先問清楚要收什麼，寫好之後存成<strong>草稿</strong>，等你預覽點頭才開放；收件後也能請它整理回應、算統計。</p>
        <p class="part__hint">token 可以只給唯讀、只限某個活動、設到期日，隨時撤銷。</p>
      </div>
      <div class="chat" aria-label="跟 AI 助手做表單的對話範例">
        <p class="chat__msg chat__msg--me">幫我做春季聚會的會後問卷：五顆星評分，問下次還來不來，選「不會」的人再問原因。</p>
        <div class="chat__msg chat__msg--ai">
          <p>好，先檢查格式再存成草稿：</p>
          <pre class="chat__cmd"><code><span class="chat__ps" aria-hidden="true">$ </span>gq validate feedback.json
<span class="chat__ok">通過檢查（0 個提醒）</span>
<span class="chat__ps" aria-hidden="true">$ </span>gq push meetup feedback.json
已建立表單 meetup/feedback（draft）</code></pre>
          <p>登入後台打開 <code>/meetup/feedback</code> 就能預覽，預覽送出不會存檔。沒問題的話跟我說一聲，我再幫你開放收件。</p>
        </div>
      </div>
    </section>

    <section v-if="past.length" class="part part--past" aria-labelledby="p4">
      <h2 id="p4" class="part__h part__h--sm">辦過的活動</h2>
      <ul class="past">
        <li v-for="e in past" :key="e.slug"><NuxtLink :to="`/${e.slug}`">{{ e.title }}</NuxtLink></li>
      </ul>
    </section>

    <footer class="foot">
      <p>Gal同好會徵集平台 · {{ year }}</p>
      <p class="foot__links">
        <a href="https://github.com/treeleaves30760/tw-gal-question" rel="noopener">原始碼（MIT）</a>
        <NuxtLink to="/admin">主辦登入</NuxtLink>
      </p>
    </footer>
  </div>
</template>

<style scoped>
.land { isolation: isolate; --w: 1180px; padding: clamp(0px, 3vw, 40px) clamp(0px, 3vw, 32px) 40px; overflow-x: clip; }

/* ── 卷頭 ── */
.sheet { box-shadow: var(--shadow); }
.sheet--hero {
  max-width: 980px; margin: 0 auto; position: relative;
  padding: clamp(36px, 7vw, 84px) clamp(20px, 7vw, 88px) clamp(28px, 5vw, 56px);
}
/* 底下再墊兩張紙，像一疊剛收回來的考卷 */
.sheet--hero::before, .sheet--hero::after {
  content: ''; position: absolute; inset: 0; z-index: -1; background: var(--paper-deep);
  box-shadow: var(--shadow); transform: rotate(-1.1deg) translate(-6px, 8px);
}
.sheet--hero::after { transform: rotate(.9deg) translate(8px, 14px); background: var(--paper); filter: brightness(.96); }

.hero__kicker { text-align: center; font-family: var(--serif); font-weight: 700; letter-spacing: .4em; color: var(--pencil); font-size: clamp(.85rem, 1.6vw, 1rem); }
.hero__title {
  text-align: center; margin: .35em 0 0; font-weight: 900; line-height: 1.12;
  font-size: clamp(2.7rem, 10.5vw, 7rem); letter-spacing: .06em;
}
.hero__line { display: block; animation: ink-in 1s var(--ease) both; }
.hero__line + .hero__line { animation-delay: .18s; }
@keyframes ink-in { from { opacity: 0; filter: blur(4px); transform: translateY(.08em); } to { opacity: 1; filter: blur(0); transform: none; } }

.hero__table {
  width: 100%; margin-top: clamp(28px, 5vw, 48px); border-collapse: collapse;
  border: 2px solid var(--ink); font-size: clamp(.92rem, 1.6vw, 1.02rem);
}
.hero__table th, .hero__table td { border: 1px solid var(--ink); padding: .7em .9em; text-align: left; vertical-align: middle; }
.hero__table th { width: 5.5em; font-family: var(--serif); font-weight: 900; letter-spacing: .2em; white-space: nowrap; background: var(--red-wash); }
.hero__score { width: 7.5em; text-align: center !important; }
.hero__score-label { display: block; font-family: var(--serif); font-weight: 900; letter-spacing: .2em; font-size: .9rem; }
.hero__circle { margin-top: .7rem; }
.hero__circle :deep(.rc__svg path) { stroke-width: 3; animation-delay: .9s; animation-duration: .7s; }
.hero__score-num { display: block; padding: 0 .3em; font-family: var(--serif); font-weight: 900; font-size: clamp(2.6rem, 6vw, 3.6rem); line-height: 1.1; color: var(--red); font-variant-numeric: tabular-nums; }

.now { margin-top: clamp(32px, 5vw, 52px); }
.now__h { font-size: 1.15rem; letter-spacing: .3em; padding-bottom: .6rem; border-bottom: 3px double var(--ink); }
.now__list { list-style: none; margin: 0; padding: 0; }
.now__link {
  display: grid; grid-template-columns: 1fr auto; grid-template-areas: 'event go' 'title go' 'due go';
  column-gap: 1.2rem; padding: 1.1rem .2rem; border-bottom: 1px solid var(--rule);
  color: inherit; text-decoration: none; transition: background .15s, padding .25s var(--ease);
}
.now__link:hover { background: var(--red-wash); padding-left: .8rem; }
.now__event { grid-area: event; font-size: .85rem; color: var(--pencil); }
.now__title { grid-area: title; font-family: var(--serif); font-weight: 900; font-size: clamp(1.25rem, 2.6vw, 1.55rem); line-height: 1.35; }
.now__due { grid-area: due; font-size: .85rem; color: var(--pencil); margin-top: .15rem; }
.now__go {
  grid-area: go; align-self: center; font-family: var(--serif); font-weight: 900; letter-spacing: .15em;
  color: var(--red); border: 2px solid currentColor; border-radius: 4px; padding: .35em .7em;
  transform: rotate(-4deg); transition: transform .2s var(--ease);
}
.now__link:hover .now__go { transform: rotate(0) scale(1.05); }
.now__empty { margin-top: 1rem; color: var(--pencil); }

/* ── 段落共用 ── */
.part { max-width: var(--w); margin: clamp(72px, 12vw, 150px) auto 0; padding: 0 clamp(20px, 4vw, 40px); }
.part__h { font-size: clamp(1.7rem, 4vw, 2.6rem); letter-spacing: .04em; line-height: 1.3; }
.part__no { color: var(--red); }
.nb { display: inline-block; }
.part__h--sm { font-size: 1.15rem; letter-spacing: .2em; }
.part__lede { margin-top: 1.1rem; font-size: 1.05rem; line-height: 1.95; max-width: 30em; }
.part__hint { margin-top: 1rem; font-size: .9rem; max-width: 30em; line-height: 1.8; padding-left: .9rem; border-left: 2px solid var(--red); }

/* ── 一、四種紙 ── */
.part--paper { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: clamp(32px, 6vw, 88px); align-items: center; }
.tabs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; margin-top: 1.8rem; max-width: 26rem; }
.tab {
  display: flex; align-items: center; gap: .6rem; min-height: 48px; padding: .5rem .8rem;
  font: inherit; font-weight: 700; color: var(--ink); background: transparent;
  border: 1.5px solid var(--rule); border-radius: 4px; cursor: pointer; text-align: left;
  transition: border-color .15s, background .15s;
}
.tab:hover { border-color: var(--ink); }
.tab[aria-selected='true'] { border-color: var(--ink); background: var(--paper-hi); box-shadow: inset 0 -3px 0 var(--red); }
.tab:focus-visible { outline: none; box-shadow: var(--focus); }
.tab__swatch { width: 26px; height: 32px; flex: none; border-radius: 2px; border: 1px solid rgba(0, 0, 0, .25); position: relative; background: var(--sw-paper); }
.tab__swatch::after { content: ''; position: absolute; left: 4px; right: 4px; bottom: 5px; height: 3px; border-radius: 2px; background: var(--sw-accent); }
.tab__desc { margin-top: 1rem; min-height: 3.6em; line-height: 1.8; max-width: 30em; }

.stack { display: grid; padding: 28px 40px 8px 0; }
.stack__sheet {
  grid-area: 1 / 1; min-height: 0; background: transparent;
  transform-origin: 30% 100%;
  transform: translate(calc(var(--d) * 22px), calc(var(--d) * -16px)) rotate(calc(var(--d) * 1.6deg)) scale(calc(1 - var(--d) * .035));
  z-index: calc(10 - var(--d));
  transition: transform .55s var(--ease), filter .55s var(--ease);
  filter: brightness(calc(1 - var(--d) * .06));
}
.demo {
  background-color: var(--paper); color: var(--ink); border-radius: var(--radius);
  padding: clamp(22px, 4vw, 40px); box-shadow: 0 1px 0 rgba(0, 0, 0, .08), 0 22px 44px -26px rgba(0, 0, 0, .55);
  min-height: 100%;
}
.demo__head { padding-bottom: 14px; margin-bottom: 18px; border-bottom: 1px solid var(--rule); }
.stack__sheet[data-preset='exam'] .demo__head { text-align: center; border-bottom: 3px double var(--ink); }
.demo__kicker { font-size: .85rem; color: var(--pencil); letter-spacing: .08em; }
.demo__title { font-family: var(--serif); font-weight: 900; font-size: clamp(1.6rem, 3.4vw, 2.2rem); letter-spacing: .08em; line-height: 1.3; }
.stack__sheet[data-preset='minimal'] .demo__title { font-family: var(--sans); letter-spacing: .02em; }
.stack__sheet[data-preset='night'] .demo__title { font-size: clamp(2rem, 4.4vw, 2.8rem); }
.demo__card { display: grid; gap: 18px; }
.demo__submit { margin-top: 22px; display: flex; justify-content: flex-end; }
.demo__btn {
  background: var(--red); color: var(--on-red); font-weight: 700; padding: .65em 1.6em;
  border-radius: var(--radius); letter-spacing: .1em;
}
.stack__sheet[data-preset='letter'] .demo__btn { border-radius: 999px; }
.demo-field-enter-active, .demo-field-leave-active { transition: opacity .3s var(--ease), transform .3s var(--ease); }
.demo-field-enter-from, .demo-field-leave-to { opacity: 0; transform: translateY(-6px); }

/* ── 二、流程 ── */
.flow {
  list-style: none; padding: 0; margin: clamp(28px, 4vw, 44px) 0 0;
  display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 2px solid var(--ink);
}
.flow__step { padding: 1.4rem 1.4rem 1.6rem 0; line-height: 1.85; font-size: .97rem; }
.flow__step + .flow__step { padding-left: 1.4rem; border-left: 1px solid var(--rule); }
.flow__h { display: flex; align-items: center; gap: .6rem; font-size: 1.3rem; margin-bottom: .6rem; }
.flow__n {
  display: inline-grid; place-items: center; width: 1.9em; height: 1.9em; flex: none;
  border: 2px solid var(--red); border-radius: 50%; color: var(--red); font-size: .85rem;
  transform: rotate(-8deg);
}
.flow__eg { margin-top: .6rem; }
.flow__eg code { font-size: .85rem; background: var(--paper-hi); padding: .15em .45em; border-radius: 3px; overflow-wrap: anywhere; }

.mini {
  margin: clamp(36px, 5vw, 56px) 0 0; background: var(--paper-hi); border: 1px solid var(--rule);
  box-shadow: var(--shadow); padding: clamp(16px, 3vw, 28px);
}
.mini__cap { font-size: .95rem; line-height: 1.8; }
.mini__fbar {
  display: flex; align-items: center; gap: .8rem; margin-top: 14px;
  border: 1px solid var(--rule); background: var(--paper); padding: .45rem .7rem; overflow-x: auto;
}
.mini__addr { font-weight: 700; font-size: .85rem; color: var(--pencil); min-width: 2em; }
.mini__formula { font-size: .92rem; white-space: nowrap; color: var(--ink); }
.mini__grid { display: grid; grid-template-columns: minmax(0, 1fr) 15rem; gap: 20px; margin-top: 14px; align-items: start; }
.mini__table { width: 100%; border-collapse: collapse; font-size: .93rem; background: var(--paper); }
.mini__table th, .mini__table td { border: 1px solid var(--rule); padding: .45rem .65rem; text-align: left; }
.mini__table thead th { background: var(--paper-deep); font-weight: 700; font-size: .82rem; color: var(--pencil); }
.mini__corner { width: 2.4em; }
.mini__rn { text-align: center !important; color: var(--pencil); font-weight: 400; font-size: .82rem; background: var(--paper-deep); }
.mini__status { padding: 0 !important; }
.mini__status select {
  width: 100%; min-height: 40px; font: inherit; font-weight: 700; color: var(--ink); background: transparent;
  border: 0; padding: 0 .6rem; cursor: pointer;
}
.mini__status select:focus-visible { outline: none; box-shadow: inset var(--focus); }
.mini__status[data-s='採用'] select { color: var(--ok); }
.mini__status[data-s='不採用'] select { color: var(--red); text-decoration: line-through; text-decoration-thickness: 2px; }
.mini__calc { margin: 0; display: grid; gap: 8px; }
.mini__res {
  display: flex; justify-content: space-between; align-items: center; gap: 1rem;
  border: 1px solid var(--rule); background: var(--paper); padding: .3rem .4rem .3rem .8rem;
  transition: border-color .15s;
}
.mini__res--on { border-color: var(--ink); box-shadow: inset 3px 0 0 var(--red); }
.mini__res dt { font-size: .85rem; color: var(--pencil); }
.mini__res dd { margin: 0; }
.mini__val {
  font: inherit; font-family: var(--serif); font-weight: 900; font-size: 1.5rem; color: var(--ink);
  background: none; border: 0; padding: .1rem .4rem; cursor: pointer; font-variant-numeric: tabular-nums; min-height: 40px;
}
.mini__val:focus-visible { outline: none; box-shadow: var(--focus); }
.mini__calc--flash .mini__val { animation: recalc .7s var(--ease); }
@keyframes recalc { 0% { color: var(--red); transform: translateY(-3px); } 100% { color: var(--ink); transform: none; } }

/* ── 三、AI ── */
.part--ai { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 6fr); gap: clamp(32px, 6vw, 88px); align-items: center; }
.part--ai strong { font-weight: 900; }
.chat { display: grid; gap: 14px; max-width: 34rem; justify-self: end; width: 100%; }
.chat__msg { padding: 1rem 1.2rem; line-height: 1.85; font-size: .97rem; }
.chat__msg--me { margin-left: 2.5rem; }
.chat__msg--me { justify-self: end; background: var(--ink); color: var(--paper); border-radius: 14px 14px 2px 14px; }
.chat__msg--ai { background: var(--paper-hi); border: 1px solid var(--rule); border-radius: 14px 14px 14px 2px; box-shadow: var(--shadow); }
.chat__msg--ai p + p, .chat__msg--ai pre + p { margin-top: .6rem; }
.chat__msg code { font-size: .88em; }
.chat__cmd {
  margin: .6rem 0 0; padding: .8rem 1rem; background: #241d12; color: #f3e6bb; border-radius: 6px;
  font-size: .85rem; line-height: 1.7; overflow-x: auto;
}
.chat__ps { color: #a8976a; }
.chat__ok { color: #9fd8a5; }

/* ── 尾 ── */
.part--past { margin-top: clamp(64px, 9vw, 110px); }
.past { list-style: none; padding: 0; margin: .8rem 0 0; display: flex; flex-wrap: wrap; gap: .4rem 1.6rem; }
.foot {
  max-width: var(--w); margin: clamp(64px, 9vw, 110px) auto 0; padding: 18px clamp(20px, 4vw, 40px) 0;
  display: flex; justify-content: space-between; gap: 1rem; flex-wrap: wrap;
  border-top: 1px solid var(--rule); font-size: .88rem;
}
.foot__links { display: flex; gap: 1.4rem; }

@media (max-width: 900px) {
  .part--paper, .part--ai { grid-template-columns: 1fr; }
  .flow { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .flow__step:nth-child(3) { padding-left: 0; border-left: 0; }
  .flow__step:nth-child(n + 3) { border-top: 1px solid var(--rule); }
  .mini__grid { grid-template-columns: 1fr; }
  .mini__calc { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .mini__res { flex-direction: column; align-items: flex-start; gap: 0; }
}
@media (max-width: 560px) {
  .hero__table th { width: auto; letter-spacing: .05em; padding: .6em; }
  .hero__score { width: 4.6em; }
  .hero__score-label { font-size: .78rem; letter-spacing: .05em; }
  .flow { grid-template-columns: 1fr; }
  .flow__step + .flow__step { padding-left: 0; border-left: 0; border-top: 1px solid var(--rule); }
  .stack { padding: 22px 22px 0 0; }
  .stack__sheet { transform: translate(calc(var(--d) * 8px), calc(var(--d) * -8px)) rotate(calc(var(--d) * 1deg)) scale(calc(1 - var(--d) * .02)); }
  .mini__table td:nth-child(2), .mini__table th:nth-child(2) { display: none; }
  .now__go { padding: .3em .5em; letter-spacing: .05em; }
}
</style>
