import { useState } from 'react';
import type { PlanStep, Plan } from './verdict';

const NO_PROOF = 'no proof yet';

function firstInState(steps: PlanStep[], state: PlanStep['state']): PlanStep | undefined {
  return steps.find((step) => step.state === state);
}

function StepDetail({ step }: { readonly step: PlanStep }) {
  return (
    <div className="plan-detail">
      {step.link === null ? <span className="plan-link">no link yet</span> : <a className="plan-link" href={step.link}>{step.link}</a>}{' '}
      {step.proofLink === null ? (
        <span className="plan-proof">{NO_PROOF}</span>
      ) : (
        <a className="plan-proof" href={step.proofLink}>
          {step.proofLink}
        </a>
      )}
    </div>
  );
}

export function PlanView({ plan }: { readonly plan: Plan }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const openStep = openIndex === null ? undefined : plan.steps[openIndex];
  const now = firstInState(plan.steps, 'now');
  const next = firstInState(plan.steps, 'next');
  return (
    <section className="plan" aria-label="Plan">
      <p className="plan-purpose">{plan.purpose}</p>
      <ol className="plan-steps">
        {plan.steps.map((step, index) => (
          <li key={index}>
            <button
              type="button"
              className="plan-step"
              data-state={step.state}
              aria-pressed={openIndex === index}
              onClick={() => {
                setOpenIndex(openIndex === index ? null : index);
              }}
            >
              <span className="plan-step-title">{step.title}</span> <span className="plan-step-state">{step.state}</span>
              {step.blockedCause === null ? null : <span className="plan-step-cause"> {step.blockedCause}</span>}
            </button>
          </li>
        ))}
      </ol>
      <p className="plan-now-next">
        Now: {now?.title ?? 'none'}. Next: {next?.title ?? 'none'}.
      </p>
      {openStep === undefined ? null : <StepDetail step={openStep} />}
    </section>
  );
}
