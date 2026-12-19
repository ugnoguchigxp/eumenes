import { useEffect, useId, useRef, useState, type ReactNode } from "react";

/** One row of a scene's choices: its title, its values and their words, and a small drawing of each. */
export type SceneryRow = {
	key: string;
	title: string;
	values: readonly string[];
	labels: Record<string, string>;
	icon(value: string, size: number): ReactNode;
};

/** One row of choices: native radio buttons, so the arrow keys move along it and choose. */
function Row({
	row,
	name,
	value,
	onSelect,
}: {
	row: SceneryRow;
	name: string;
	value: string;
	onSelect(value: string): void;
}) {
	return (
		<div className="scenery-controls-row">
			<span className="scenery-controls-title" aria-hidden="true">
				{row.title}
			</span>
			<fieldset
				className="scenery-controls-choices"
				role="radiogroup"
				aria-label={row.title}
			>
				{row.values.map((id) => (
					<label key={id}>
						<input
							type="radio"
							name={name}
							checked={value === id}
							onChange={() => onSelect(id)}
						/>
						<span>
							{row.icon(id, 14)}
							{row.labels[id]}
						</span>
					</label>
				))}
			</fieldset>
		</div>
	);
}

/**
 * A scene's own small control at the right edge of the avatar area: tiny drawings of what is now
 * chosen, one a row. It opens a quiet translucent panel to choose each.
 */
export function SceneryControls<Choice extends Record<string, string>>({
	label,
	panelLabel,
	rows,
	choice,
	automatic,
	onChange,
	onReset,
	error,
}: {
	/** The button's name, saying what it chooses. */
	label: string;
	panelLabel: string;
	rows: readonly SceneryRow[];
	choice: Choice;
	/** Whether the choice is the scene's own default: then there is nothing to reset. */
	automatic: boolean;
	onChange(next: Partial<Choice>): void;
	onReset(): void;
	/** Why the last save failed; absent or null: none. */
	error?: string | null;
}) {
	const [open, setOpen] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	const panel = useId();
	useEffect(() => {
		if (!open) return;
		const away = (event: PointerEvent) => {
			if (!root.current?.contains(event.target as Node)) setOpen(false);
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key !== "Escape") return;
			// Focus comes back to the button only from inside the panel; typing elsewhere keeps it.
			const inside = root.current?.contains(document.activeElement);
			setOpen(false);
			if (inside) button.current?.focus();
		};
		document.addEventListener("pointerdown", away);
		document.addEventListener("keydown", escape);
		return () => {
			document.removeEventListener("pointerdown", away);
			document.removeEventListener("keydown", escape);
		};
	}, [open]);
	// Opened, the panel takes the focus on the first row's choice.
	useEffect(() => {
		if (!open) return;
		root.current
			?.querySelector<HTMLInputElement>(".scenery-controls-panel input:checked")
			?.focus();
	}, [open]);
	return (
		<div className="scenery-controls" ref={root}>
			<button
				ref={button}
				type="button"
				className="scenery-controls-button"
				aria-label={label}
				aria-expanded={open}
				aria-controls={open ? panel : undefined}
				onClick={() => setOpen((now) => !now)}
			>
				{rows.map((row) => (
					<span key={row.key} className="scenery-controls-mark">
						{row.icon(choice[row.key]!, 11)}
					</span>
				))}
			</button>
			{open && (
				<fieldset
					id={panel}
					className="scenery-controls-panel"
					aria-label={panelLabel}
				>
					{rows.map((row) => (
						<Row
							key={row.key}
							row={row}
							name={`${panel}-${row.key}`}
							value={choice[row.key]!}
							onSelect={(value) =>
								onChange({ [row.key]: value } as Partial<Choice>)
							}
						/>
					))}
					{error && (
						<p className="scenery-controls-error" role="alert">
							{error}
						</p>
					)}
					<button
						type="button"
						className="scenery-controls-reset"
						disabled={automatic}
						onClick={() => {
							onReset();
							// The button disables itself: focus goes back to the panel's button.
							button.current?.focus();
						}}
					>
						自動に戻す
					</button>
				</fieldset>
			)}
		</div>
	);
}
