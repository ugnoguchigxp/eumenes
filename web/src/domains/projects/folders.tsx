import {
	Button,
	Input,
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@eumenes/design-system";
import { useId, useState } from "react";
import type { EumenesClient } from "../../../../client";

type Workspace = Awaited<ReturnType<EumenesClient["projects"]["workspace"]>>;
type Folder = Workspace["folders"][number];

export type ProjectTools = "folders" | "history";
export type ProjectFolderBrowser = {
	path: string;
	change(path: string): void;
	choose(): void;
	pending: boolean;
	message: string;
};
const allFolders = "all";

export function ProjectToolbar({
	folders,
	folder,
	disabled,
	open,
	tools,
	toggle,
}: {
	folders: Folder[];
	folder?: Folder;
	disabled: boolean;
	open(id: string | null): void;
	tools: ProjectTools | null;
	toggle(tools: ProjectTools): void;
}) {
	return (
		<div className="projects-toolbar">
			<Select
				value={folder?.id ?? allFolders}
				disabled={disabled}
				onValueChange={(value) => open(value === allFolders ? null : value)}
			>
				<SelectTrigger
					aria-label="作業フォルダー"
					size="sm"
					className="projects-folder-select"
				>
					<SelectValue />
				</SelectTrigger>
				<SelectContent>
					<SelectItem value={allFolders}>すべてのプロジェクト</SelectItem>
					{folders.map((item) => (
						<SelectItem key={item.id} value={item.id} title={item.root}>
							{item.name}
							{item.available ? "" : "（利用不可）"}
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				aria-expanded={tools === "folders"}
				onClick={() => toggle("folders")}
			>
				{folders.length ? "フォルダー管理" : "フォルダーを登録"}
			</Button>
			<Button
				type="button"
				variant="ghost"
				size="sm"
				aria-expanded={tools === "history"}
				onClick={() => toggle("history")}
			>
				プロジェクト履歴
			</Button>
		</div>
	);
}

export function ProjectFolders({
	folder,
	disabled,
	browser,
	register,
	retire,
}: {
	folder?: Folder;
	disabled: boolean;
	browser?: ProjectFolderBrowser;
	register(root: string): Promise<boolean>;
	retire(id: string): void;
}) {
	const [typedPath, setTypedPath] = useState("");
	const path = browser?.path ?? typedPath;
	const changePath = browser?.change ?? setTypedPath;
	const pathId = useId();
	const busy = disabled || !!browser?.pending;
	return (
		<section aria-label="プロジェクトフォルダー" className="projects-folders">
			{folder && (
				<div className="projects-folder-location">
					<code>{folder.root}</code>
					<Button
						variant="ghost"
						disabled={disabled}
						onClick={() => retire(folder.id)}
					>
						登録解除
					</Button>
				</div>
			)}
			<form
				onSubmit={async (event) => {
					event.preventDefault();
					if (!busy && path.trim() && (await register(path.trim())))
						changePath("");
				}}
			>
				<label htmlFor={pathId}>Git リポジトリの絶対パス</label>
				<div className="projects-folder-path">
					<Input
						id={pathId}
						type="text"
						value={path}
						disabled={busy}
						onChange={(event) => changePath(event.target.value)}
						maxLength={4096}
					/>
					{browser && (
						<Button
							type="button"
							variant="outline"
							aria-label="参照…"
							disabled={busy}
							loading={browser.pending}
							onClick={browser.choose}
						>
							参照…
						</Button>
					)}
				</div>
				{browser?.message && <p role="alert">{browser.message}</p>}
				<Button type="submit" disabled={busy || !path.trim()}>
					登録して開く
				</Button>
			</form>
		</section>
	);
}

export function ProjectFolderLinks({
	folders,
	links,
	disabled,
	link,
	unlink,
}: {
	folders: Workspace["folders"];
	links: Workspace["folderLinks"];
	disabled: boolean;
	link(folder: string, makeDefault: boolean): void;
	unlink(folder: string): void;
}) {
	const [addition, setAddition] = useState("");
	const choices = folders.filter(
		(folder) =>
			folder.available && !links.some(({ folderId }) => folderId === folder.id),
	);
	return (
		<details>
			<summary>このプロジェクトの作業フォルダー</summary>
			<ul>
				{links.map(({ folderId, isDefault }) => {
					const folder = folders.find(({ id }) => id === folderId);
					if (!folder) return null;
					return (
						<li key={folderId}>
							<span title={folder.root}>
								{folder.name}
								{isDefault ? "（既定）" : ""}
							</span>
							{!isDefault && folder.available && (
								<Button
									variant="ghost"
									disabled={disabled}
									onClick={() => link(folderId, true)}
								>
									既定にする
								</Button>
							)}
							<Button
								variant="ghost"
								disabled={disabled}
								onClick={() => unlink(folderId)}
							>
								関連付けを解除
							</Button>
						</li>
					);
				})}
			</ul>
			{choices.length > 0 && (
				<form
					onSubmit={(event) => {
						event.preventDefault();
						if (addition) link(addition, false);
						setAddition("");
					}}
				>
					<Select
						value={addition}
						onValueChange={setAddition}
						disabled={disabled}
					>
						<SelectTrigger
							aria-label="フォルダーを追加"
							size="sm"
							className="projects-folder-select"
						>
							<SelectValue placeholder="フォルダーを追加" />
						</SelectTrigger>
						<SelectContent>
							{choices.map(({ id, name }) => (
								<SelectItem key={id} value={id}>
									{name}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
					<Button type="submit" disabled={!addition || disabled}>
						追加
					</Button>
				</form>
			)}
		</details>
	);
}
