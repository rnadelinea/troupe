/** A looked-up value that differs from yours, and the choice between them. */
export function Offer({
  children,
  onUse,
  onKeep,
}: {
  children: React.ReactNode;
  onUse: () => void;
  onKeep: () => void;
}) {
  return (
    <div className="offer" role="status">
      <p className="slip-text">{children}</p>
      <div className="offer-actions">
        <button type="button" className="text-action" onClick={onKeep}>
          Keep mine
        </button>
        <button type="button" className="text-action" onClick={onUse}>
          Use new
        </button>
      </div>
    </div>
  );
}
