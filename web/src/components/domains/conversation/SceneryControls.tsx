import { useId, useRef, type ReactNode } from "react";

/** One row of a scene's choices: its title, its values and their words, and a small drawing of each. */
export type SceneryRow = {
	key: string;
	title: string;
	values: readonly string[];
	labels: Record<string, string>;
	icon(value: string, size: number): ReactNode;
	/** What a press on the value already chosen does; absent: nothing. */
	onAgain?(): void;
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
							// (A radio button already chosen tells of no change.)
							onClick={() => value === id && row.onAgain?.()}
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

/** The chosen scene's own section of the theme menu: a row for each choice, and the way back. */
export function SceneryControls<Choice extends Record<string, string>>({
	label,
	rows,
	choice,
	automatic,
	onChange,
	onReset,
	error,
}: {
	label: string;
	rows: readonly SceneryRow[];
	choice: Choice;
	/** Whether the choice is the scene's own default: then there is nothing to reset. */
	automatic: boolean;
	onChange(next: Partial<Choice>): void;
	onReset(): void;
	/** Why the last save failed; absent or null: none. */
	error?: string | null;
}) {
	const root = useRef<HTMLFieldSetElement>(null);
	const id = useId();
	return (
		<fieldset ref={root} className="avatar-view-section" tabIndex={-1}>
			<legend>{label}</legend>
			{rows.map((row) => (
				<Row
					key={row.key}
					row={row}
					name={`${id}-${row.key}`}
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
				disabled={automatic}
				onClick={() => {
					onReset();
					// The button disables itself: focus stays in the section.
					root.current?.focus();
				}}
			>
				自動に戻す
			</button>
		</fieldset>
	);
}
