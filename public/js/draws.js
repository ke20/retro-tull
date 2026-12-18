// Shared draws: the speaking wheel and the slot machine. The server picks the winner;
// every browser animates towards the same result.
import { store, person } from './store.js';
import { Avatar } from './ui.js';
import { sound } from './sound.js';

const { computed, ref, watch, nextTick, onMounted } = Vue;

const COLORS = ['#ff9f9f', '#ffd27f', '#fff38a', '#a8f0a1', '#8fe3ff', '#9fb8ff', '#d4a5ff', '#ffb3e6', '#b6f2d6', '#ffc89a'];

export const Wheel = {
  props: { candidates: Array, spin: Object },
  setup(props) {
    const rotation = ref(0);
    const duration = ref(0);
    const R = 140;
    const slices = computed(() => {
      const n = props.candidates.length;
      return props.candidates.map((id, i) => {
        const a0 = (i / n) * 2 * Math.PI - Math.PI / 2;
        const a1 = ((i + 1) / n) * 2 * Math.PI - Math.PI / 2;
        const mid = (a0 + a1) / 2;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const p = person(id);
        const path =
          n === 1
            ? `M ${R} 0 A ${R} ${R} 0 1 1 ${R - 0.01} 0 Z`
            : `M 0 0 L ${R * Math.cos(a0)} ${R * Math.sin(a0)} A ${R} ${R} 0 ${large} 1 ${R * Math.cos(a1)} ${R * Math.sin(a1)} Z`;
        return {
          id,
          path,
          color: COLORS[i % COLORS.length],
          p,
          labelAngle: (mid * 180) / Math.PI,
          ix: R * 0.78 * Math.cos(mid),
          iy: R * 0.78 * Math.sin(mid),
        };
      });
    });

    function animate(spin) {
      if (!spin) return;
      const n = spin.candidates.length;
      const i = spin.candidates.indexOf(spin.winnerId);
      const seg = 360 / n;
      const center = (i + 0.5) * seg;
      const elapsed = store.now - spin.at;
      const left = spin.durationMs - elapsed - 150;
      const base = rotation.value - (rotation.value % 360);
      const target = base + 360 * 6 + (360 - center);
      if (left < 300) {
        duration.value = 0;
        rotation.value = target;
      } else {
        duration.value = 0;
        nextTick(() => {
          duration.value = left;
          rotation.value = target;
        });
        sound.spinTicks(left);
        setTimeout(() => sound.fanfare(), left);
      }
    }
    watch(() => props.spin?.id, () => animate(props.spin));
    onMounted(() => props.spin && animate(props.spin));

    const short = (s) => (s.length > 10 ? s.slice(0, 9) + '…' : s);
    return { slices, rotation, duration, R, short };
  },
  template: `
    <div class="wheel">
      <div class="wheel-pointer">▼</div>
      <svg viewBox="-150 -150 300 300" class="wheel-svg" role="img" :aria-label="$t('wheel.label')">
        <g :style="{ transform: 'rotate(' + rotation + 'deg)', transition: duration ? 'transform ' + duration + 'ms cubic-bezier(.12,.6,.1,1)' : 'none' }">
          <circle r="146" fill="#fff" stroke="#2b2d42" stroke-width="4" />
          <g v-for="s in slices" :key="s.id">
            <circle v-if="slices.length === 1" :r="R" :fill="s.color" />
            <path v-else :d="s.path" :fill="s.color" stroke="#fff" stroke-width="2" />
            <g :transform="'translate(' + s.ix + ',' + s.iy + ') rotate(' + (s.labelAngle + 90) + ')'">
              <text v-if="s.p.avatar.kind !== 'image'" text-anchor="middle" dominant-baseline="central" font-size="22">{{ s.p.avatar.emoji }}</text>
              <image v-else :href="s.p.avatar.url" x="-13" y="-13" width="26" height="26" />
            </g>
            <g :transform="'rotate(' + s.labelAngle + ') translate(' + (R * 0.45) + ',0)'">
              <text text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="#2b2d42">{{ short(s.p.name) }}</text>
            </g>
          </g>
          <circle r="18" fill="#2b2d42" />
        </g>
        <text v-if="!slices.length" y="60" text-anchor="middle" dominant-baseline="central" font-size="16" fill="#6b7088">{{ $t('wheel.empty') }}</text>
      </svg>
    </div>`,
};

const ITEM = 96;

export const SlotMachine = {
  components: { Avatar },
  props: { spin: Object, winnerId: String },
  setup(props) {
    const reels = ref([[], [], []]);
    const offsets = ref([0, 0, 0]);
    const durations = ref([0, 0, 0]);

    function build(spin) {
      if (!spin) return;
      const elapsed = store.now - spin.at;
      const total = spin.durationMs - 200;
      const stops = [total * 0.55, total * 0.78, total];
      reels.value = stops.map((_, r) => {
        const strip = [];
        const loops = 5 + r * 2;
        for (let k = 0; k < loops; k++) strip.push(...[...spin.candidates].sort(() => Math.random() - 0.5));
        strip.push(spin.winnerId);
        return strip;
      });
      offsets.value = [0, 0, 0];
      durations.value = [0, 0, 0];
      nextTick(() =>
        requestAnimationFrame(() => {
          durations.value = stops.map((s) => Math.max(0, s - elapsed));
          offsets.value = reels.value.map((strip) => -(strip.length - 1) * ITEM);
        }),
      );
      if (total - elapsed > 300) sound.spinTicks(total - elapsed);
    }
    watch(() => props.spin?.id, () => build(props.spin));
    onMounted(() => props.spin && build(props.spin));

    return { reels, offsets, durations, person, ITEM };
  },
  template: `
    <div class="slot">
      <div class="slot-top">🎰 JACKPOT 🎰</div>
      <div class="slot-window">
        <div v-for="(strip, r) in reels" :key="r" class="reel">
          <div class="reel-strip" :style="{ transform: 'translateY(' + offsets[r] + 'px)', transition: durations[r] ? 'transform ' + durations[r] + 'ms cubic-bezier(.2,.7,.15,1)' : 'none' }">
            <div v-if="!strip.length" class="reel-item">❓</div>
            <div v-for="(id, k) in strip" :key="k" class="reel-item"><Avatar :p="person(id)" :size="64" /></div>
          </div>
        </div>
      </div>
      <div class="slot-lever" aria-hidden="true"></div>
    </div>`,
};
