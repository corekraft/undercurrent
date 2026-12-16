import { useState } from 'react';
import type { PlanStep, Plan } from './verdict';

const NO_PROOF = 'no proof yet';
const NO_LINK = 'no link yet';
const GITHUB_ITEM = /^https:\/\/github\.com\/[^/]+\/([^/]+)\/(?:issues|pull)\/(\d+)$/;

function firstInState(steps: PlanStep[], state: PlanStep['state']): PlanStep | undefined {
  return steps.find((step) => step.state === state);
}

function linkLabel(address: string): string {
  const match = GITHUB_ITEM.exec(address);
  return match === null ? address : `${match[1]}#${match[2]}`;
}

function StepLink({ address, kind, missing }: { readonly address: string | null; readonly kind: 'link' | 'proof'; readonly missing: string }) {
  const className = `plan-${kind}`;
  return address === null ? (
    <span className={className}>{missing}</span>
  ) : (
    <a className={className} href={address}>
      {linkLabel(address)}
    </a>
  );
}

function StepDetail({ step }: { readonly step: PlanStep }) {
  return (
    <div className="plan-detail">
      <StepLink address={step.link} kind="link" missing={NO_LINK} />
      <StepLink address={step.proofLink} kind="proof" missing={NO_PROOF} />
    </div>
  );
}

export function PlanView({ plan, fresh = true }: { readonly plan: Plan; readonly fresh?: boolean }) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const openStep = openIndex === null ? undefined : plan.steps[openIndex];
  const now = firstInState(plan.steps, 'now');
  const next = firstInState(plan.steps, 'next');
  return (
    <section className="plan" aria-label="Plan" data-fresh={String(fresh)}>
      <p className="plan-purpose">{plan.purpose}</p>
      <ol className="plan-steps">
        {plan.steps.map((step, index) => (
          <li key={index} data-state={step.state}>
            <button
              type="button"
              className="plan-step"
              data-state={step.state}
              aria-pressed={openIndex === index}
              aria-current={step.state === 'now' ? 'step' : undefined}
              onClick={() => { setOpenIndex(openIndex === index ? null : index); }}
            >
              <span className="plan-step-mark" aria-hidden="true" />
              <span className="plan-step-title">{step.title}</span>
              <span className="plan-step-state">{step.state}</span>
              {step.blockedCause === null ? null : <span className="plan-step-cause">{step.blockedCause}</span>}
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
