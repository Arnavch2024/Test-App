import type { Mood } from '../shared/api.ts';

const LABEL: Record<Mood, string> = {
  guarded: 'Margaret sits very upright, watching you.',
  upset: 'Margaret has turned away from you and folded her arms.',
  settled: 'Margaret is looking at you and listening.',
  warm: 'Margaret has turned towards you and is smiling a little.',
};

const BROWS: Record<Mood, [string, string]> = {
  guarded: ['M124 131q11-5 22-1', 'M174 130q11-4 22 1'],
  upset: ['M124 127q11 0 22 8', 'M174 135q11-8 22-8'],
  settled: ['M124 129q11-6 22-2', 'M174 127q11-4 22 2'],
  warm: ['M124 127q11-8 22-3', 'M174 124q11-5 22 3'],
};

const MOUTH: Record<Mood, string> = {
  guarded: 'M147 185q13 0 26 0',
  upset: 'M147 189q13-8 26 0',
  settled: 'M146 184q14 5 28 0',
  warm: 'M143 182q17 13 34 0',
};

/** The things she talks about, around her chair: Frank, the radio, her tea and her roses. */
function Room() {
  return (
    <>
      <rect className="p-floor" x="-90" y="306" width="480" height="34" />
      <g>
        <rect className="p-wood" x="-68" y="34" width="78" height="92" rx="4" />
        <rect className="p-photo" x="-60" y="42" width="62" height="76" />
        <path className="p-suit" d="M-54 118q0-30 16-30t16 30z" />
        <path className="p-dress" d="M-32 118q0-26 14-26t14 26z" />
        <g className="p-skin">
          <circle cx="-38" cy="78" r="9" />
          <circle cx="-18" cy="83" r="8" />
        </g>
        <path
          className="p-young-hair"
          d="M-47 77q1-11 9-11t9 11q-9-6-18 0zM-26 86q-3-13 8-13t8 13q-2-8-8-8t-8 8z"
        />
      </g>
      <g>
        <rect className="p-sky" x="284" y="30" width="86" height="118" />
        <path className="p-hill" d="M284 128q30-22 86-8v28h-86z" />
        <path className="p-frame" d="M327 30v118M284 86h86M284 30h86v118h-86z" />
        <path
          className="p-curtain"
          d="M276 20h30q-2 74-22 138h-14q8-66 6-138zM378 20h-30q2 74 22 138h14q-8-66-6-138z"
        />
        <path className="p-rail" d="M268 20h118" />
      </g>
      <g>
        <path className="p-stem" d="M322 226v-34M322 214q-16-8-18-22M322 212q14-8 18-18" />
        <g className="p-rose">
          <circle cx="322" cy="184" r="11" />
          <circle cx="303" cy="190" r="9" />
          <circle cx="341" cy="192" r="9" />
        </g>
        <path className="p-petal" d="M317 184q5-6 10 0M299 190q4-5 8 0M337 192q4-5 8 0" />
        <path className="p-vase" d="M310 218h24q-4 10 2 20 4 12-6 20h-16q-10-8-6-20 6-10 2-20z" />
        <path className="p-wood" d="M290 258h64v8h-64zM298 266h6v56h-6zM340 266h6v56h-6z" />
      </g>
      <g>
        <path className="p-radio" d="M-76 204q0-10 10-10h52q10 0 10 10v40h-72z" />
        <circle className="p-speaker" cx="-55" cy="221" r="14" />
        <path className="p-dial" d="M-34 208h22M-34 216h22M-34 224h22" />
        <circle className="p-knob" cx="-23" cy="235" r="4" />
        <path className="p-aerial" d="M-14 194l16-36" />
        <path className="p-steam" d="M14 216q-5-7 0-13t0-13M23 216q-5-7 0-13t0-13" />
        <path className="p-cup" d="M6 222h26q0 22-13 22T6 222zM32 226q10 0 8 7t-11 6" />
        <path className="p-wood" d="M-84 244h130v9H-84zM-74 253h7v70h-7zM30 253h7v70h-7z" />
      </g>
    </>
  );
}

/** What she is doing while she isn't talking. */
export type Attention = 'idle' | 'listening' | 'thinking';

/** Her face and posture are the only cue to how she feels: students must read them, as in life. */
export function Portrait(props: { mood: Mood; speaking?: boolean; attention?: Attention }) {
  const { mood, speaking = false, attention = 'idle' } = props;
  return (
    <figure
      className="portrait"
      data-mood={mood}
      data-speaking={speaking}
      data-attention={attention}
    >
      <svg viewBox="-90 0 480 340" aria-hidden="true">
        <Room />
        <path className="p-chair-back" d="M46 340V146q0-52 52-52h124q52 0 52 52v194z" />
        <path className="p-chair" d="M62 340V152q0-42 42-42h112q42 0 42 42v188z" />
        <path
          className="p-lace"
          d="M80 110h160v44q-10 13-20 0-10 13-20 0-10 13-20 0-10 13-20 0-10 13-20 0-10 13-20 0-10 13-20 0-10 13-20 0z"
        />
        <g className="p-person">
          <g className="p-body">
            <path className="p-cardigan" d="M60 420q4-172 66-184h68q62 12 66 184z" />
            <path className="p-blouse" d="M132 234l28 56 28-56z" />
            <path className="p-seam" d="M160 290v130M132 234l28 56 28-56" />
            <g className="p-buttons">
              <circle cx="167" cy="304" r="3" />
              <circle cx="167" cy="326" r="3" />
            </g>
            <circle className="p-brooch" cx="141" cy="262" r="5" />
          </g>
          <g className="p-head">
            <path className="p-skin" d="M143 205h34v32q-17 17-34 0z" />
            <circle className="p-hair" cx="160" cy="76" r="26" />
            <path
              className="p-hair"
              d="M98 156q-8-74 62-76 70 2 62 76-4 20-14 26l-96 0q-10-6-14-26z"
            />
            <path className="p-skin" d="M110 146q2-44 50-46 48 2 50 46 0 72-50 74-50-2-50-74z" />
            <path className="p-hair" d="M108 148q4-50 58-52 42 4 46 52-18-26-50-30-34 4-54 30z" />
            <path
              className="p-strands"
              d="M146 62q14-9 28 0M144 76q16-8 32 0M116 122q14-22 38-26M204 122q-12-18-28-24"
            />
            <g className="p-face">
              <g className="p-cheeks">
                <ellipse cx="126" cy="176" rx="8" ry="5" />
                <ellipse cx="194" cy="176" rx="8" ry="5" />
              </g>
              <g className="p-lines">
                <path d={BROWS[mood][0]} />
                <path d={BROWS[mood][1]} />
                <path d={MOUTH[mood]} className="p-mouth" />
                <path d="M160 152q-6 14 2 16" />
                <path d="M126 166q6 5 14 3M180 169q8 2 14-3" className="p-soft" />
                <path d="M127 157q8-6 16 0M177 157q8-6 16 0" className="p-smiling-eyes" />
              </g>
              <g className="p-eyes">
                <circle cx="135" cy="150" r="4" />
                <circle cx="185" cy="150" r="4" />
              </g>
              <g className="p-glasses">
                <circle cx="135" cy="150" r="18" />
                <circle cx="185" cy="150" r="18" />
                <path d="M153 148q7-5 14 0M117 146l-9-3M203 146l9-3" />
              </g>
              <ellipse className="p-open-mouth" cx="160" cy="186" rx="9" ry="6" />
            </g>
          </g>
          <g className="p-folded">
            <path className="p-sleeve-edge" d="M234 330q-64 6-112-24" />
            <path className="p-sleeve" d="M234 330q-64 6-112-24" />
            <path className="p-sleeve-edge" d="M86 330q62 6 104-22" />
            <path className="p-sleeve" d="M86 330q62 6 104-22" />
            <path className="p-hand" d="M192 307l16-7" />
          </g>
        </g>
        <path
          className="p-arm"
          d="M34 340v-62q0-16 17-16t17 16v62zM252 340v-62q0-16 17-16t17 16v62z"
        />
      </svg>
      <figcaption>{LABEL[mood]}</figcaption>
    </figure>
  );
}
