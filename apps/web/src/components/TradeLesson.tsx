'use client';

import { useState } from 'react';
import { ArrowRight, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { ConsequenceFinding, GuidedRealityKey } from '@/lib/reality-layout';
import styles from './TradeLesson.module.css';

type Outcome = 'Executed' | 'Blocked' | 'Held' | 'Resized';

interface LessonProps {
  question: string;
  subtitle: string;
  dates: [string, string];
  purchase: string;
  sale: string;
  alternative: string;
  decision: GuidedRealityKey;
  options: { key: GuidedRealityKey; label: string }[];
  caption?: string;
  result?: ConsequenceFinding;
  onChoose: (key: GuidedRealityKey) => void;
  onReveal: () => void;
  onCustom?: () => void;
  onContinue?: () => void;
}

function outcomeFor(decision: GuidedRealityKey, result?: ConsequenceFinding): Outcome | undefined {
  switch (result?.event?.status) {
    case 'FAILED_DEPENDENCY':
    case 'FAILED_ONCHAIN': return 'Blocked';
    case 'HELD': return 'Held';
    case 'SKIPPED': return decision === 'BUY_LESS_HOLD' ? 'Held' : undefined;
    case 'SCALED': return 'Resized';
    case 'EXECUTED': return 'Executed';
  }
}

function ForkDrawing({ purchase, sale, alternative, dates, outcome, changed }: Pick<LessonProps,
  'purchase' | 'sale' | 'alternative' | 'dates'> & { outcome?: Outcome; changed: boolean }) {
  const blocked = outcome === 'Blocked';
  const end = outcome === 'Held' ? 575 : 508;
  return (
    <figure className={styles.drawing} aria-label="Recorded and alternative trades">
      <div className={styles.axis}><span>{dates[0]}</span><span>{dates[1]}</span></div>
      <div className={styles.pathLabel}><span>Recorded sale</span><strong>{sale}</strong></div>
      <svg viewBox="0 0 600 230" aria-hidden="true" fill="none">
        {Array.from({length: 31}, (_, i) => (
          <path key={i} d={`M${i * 20} 0v${i % 5 ? 5 : 12} M${i * 20} 230v-${i % 5 ? 5 : 12}`} stroke="var(--fm-divider)" />
        ))}
        <path d="M100 18V212 M508 18V212" stroke="var(--fm-muted)" strokeDasharray="2 6" />
        {Array.from({length: 17}, (_, i) => (
          <g key={i} strokeWidth="1.4">
            <path d={`M0 ${86+i*3.6} Q65 ${114+i*1.2} 100 115 C${180+i*9} 115 222 ${-34+i*9} 508 43`} stroke="var(--fm-ink)" opacity=".65"/>
            <path d={`M100 115 C${180+i*9} 115 222 ${264-i*9} ${end} 187`} stroke="var(--fm-alt)" opacity={changed ? .95 : .42}/>
          </g>
        ))}
        <circle cx="100" cy="115" r="14" fill="#BDFF69" stroke="#080B10" strokeWidth="3"/>
        <circle cx="100" cy="115" r="4" fill="#080B10"/>
        <circle cx="508" cy="43" r="8" fill="var(--fm-ink)"/>
        <g key={outcome ?? 'unknown'} className={outcome ? styles.arrival : undefined}>
          {blocked ? <path d="M508 170v34" stroke="var(--fm-conflict)" strokeWidth="7"/> :
            <circle cx={end} cy="187" r="9" fill={outcome ? 'var(--fm-alt)' : 'var(--fm-page)'} stroke="var(--fm-alt)" strokeWidth="3"/>}
        </g>
      </svg>
      <div className={styles.pathLabel}>
        <span>{changed ? alternative : purchase}</span>
        <strong style={{color: blocked ? 'var(--fm-conflict)' : 'var(--fm-accent-ink-iris)'}}>
          {outcome ?? (changed ? 'Outcome hidden' : 'Change the buy')}
        </strong>
      </div>
    </figure>
  );
}

export function TradeLesson(props: LessonProps) {
  const { decision, result, onChoose } = props;
  const [prediction, setPrediction] = useState<Outcome>();
  const original = decision === 'ORIGINAL';
  const outcome = outcomeFor(decision, result);
  const gap = result?.shortfall;
  function choose(key: GuidedRealityKey) {
    setPrediction(undefined);
    onChoose(key);
  }

  return (
    <section id="reality-explorer" aria-label="Forkmorrow Reality Explorer" className={styles.lesson}>
      <div className={styles.spread}>
        <div>
          <p className={styles.kicker}>Solana wallet replay</p>
          <h1>{props.question}</h1>
          <p className={styles.intro}>{props.subtitle} Change one trade and follow the same wallet forward.</p>
          <p className={styles.caption}>{props.caption}</p>
        </div>
        <ForkDrawing {...props} outcome={outcome} changed={!original}/>
      </div>
      <div className={styles.controls}>
        <div>
          <h2>Choose your buy</h2>
          <p className={styles.hint}>Recorded trade · {props.purchase}</p>
          <div role="group" aria-label="Purchase and replay rule" className={styles.options}>
            {props.options.map(opt => (
              <button key={opt.key} type="button" aria-pressed={decision === opt.key} onClick={() => choose(opt.key)}>
                {opt.label}
              </button>
            ))}
          </div>
          {props.onCustom && <button type="button" className={styles.textButton} onClick={props.onCustom}>
            <SlidersHorizontal size={16}/> Try a custom amount
          </button>}
        </div>
        <div aria-live="polite">
          {original ? <>
            <h2>Same buy, two rules</h2>
            <p className={styles.hint}>Try a smaller purchase. Which rule would you use for the next trade?</p>
            <dl className={styles.rules}>
              <dt>Strict</dt><dd>Attempt the original sale at its full size.</dd>
              <dt>Hold</dt><dd>Keep the tokens and leave later trades alone.</dd>
            </dl>
          </> : !result ? <>
            <h2>What happens to the sale?</h2>
            <p className={styles.hint}>Make a prediction or go straight to the result.</p>
            <div role="group" aria-label="Your prediction" className={styles.guesses}>
              {(['Executed', 'Blocked', 'Held', 'Resized'] as const).map(answer =>
                <button type="button" key={answer} aria-pressed={prediction === answer}
                  onClick={() => setPrediction(prediction === answer ? undefined : answer)}>{answer}</button>)}
            </div>
            <button className={styles.primary} type="button" onClick={props.onReveal}>Follow the later sale <ArrowRight size={17}/></button>
          </> : <>
            {prediction && outcome && <p className={styles.kicker}>{prediction === outcome ? 'Correct prediction' : `You chose ${prediction} · Result: ${outcome}`}</p>}
            <h2>{result.headline}</h2>
            <p>{result.explanation}</p>
            {gap && <dl className={styles.metrics}>
              <div><dt>Needed</dt><dd>{gap.requiredFormatted}</dd></div>
              <div><dt>Available</dt><dd>{gap.availableFormatted ?? 'Unknown'}</dd></div>
              <div><dt>Short by</dt><dd>{gap.shortfallFormatted ?? 'Unknown'}</dd></div>
            </dl>}
            <div className={styles.actions}>
              <a href="#consequences-chapter" className="inline-flex items-center min-h-11 underline underline-offset-4 text-sm font-medium">Practice sizing a sale</a>
              <button className={styles.primary} type="button" onClick={props.onContinue}>Open full demo <ArrowRight size={17}/></button>
              <button type="button" className={styles.textButton} onClick={() => choose('ORIGINAL')}><RotateCcw size={15}/> Reset</button>
            </div>
          </>}
        </div>
      </div>
    </section>
  );
}
