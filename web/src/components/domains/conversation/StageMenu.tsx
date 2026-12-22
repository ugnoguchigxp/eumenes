import { type ReactNode, type Ref } from "react";

/** One of the menus at the lower left of the avatar area. Its panel opens above the row of names. */
export function StageMenu({
	label,
	className = "",
	open,
	onOpenChange,
	children,
	ref,
}: {
	label: string;
	className?: string;
	open: boolean;
	onOpenChange(open: boolean): void;
	children: ReactNode;
	ref?: Ref<HTMLDetailsElement>;
}) {
	return (
		<details ref={ref} className={`avatar-menu ${className}`} open={open}>
			<summary
				onClick={(event) => {
					// The stage keeps which menu is open; the element only shows it.
					event.preventDefault();
					onOpenChange(!open);
				}}
			>
				{label}
			</summary>
			{open && <div className="avatar-view-fields">{children}</div>}
		</details>
	);
}
