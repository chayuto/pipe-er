interface Props {
  hasHovered: boolean
  hasActed: boolean
  onDismiss: () => void
}

export function OnboardingTip({ hasHovered, hasActed, onDismiss }: Props) {
  return (
    <div className="onboarding" data-testid="onboarding-tip" role="region" aria-label="First shift quick guide">
      <span className={`step${hasHovered ? ' done' : ''}`}>1. Hover any token</span>
      <span className={`step${hasHovered ? ' done' : ''}`}>2. Check verdict</span>
      <span className={`step${hasActed ? ' done' : ''}`}>3. Stamp <kbd>A</kbd> (clean) or <kbd>E</kbd>/<kbd>Q</kbd> (corrupt)</span>
      <span className="spacer" />
      <button type="button" className="btn" data-testid="onboarding-dismiss" onClick={onDismiss}>
        Dismiss
      </button>
    </div>
  )
}
