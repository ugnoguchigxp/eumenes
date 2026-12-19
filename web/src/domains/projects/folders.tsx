import { Button } from "@eumenes/design-system";
import { useState } from "react";
import type { EumenesClient } from "../../../../client";

type Workspace = Awaited<ReturnType<EumenesClient["projects"]["workspace"]>>;
type Folder = Workspace["folders"][number];

export type ProjectTools = "folders" | "history";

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
			<select
				aria-label="作業フォルダー"
				value={folder?.id ?? ""}
				disabled={disabled}
				onChange={(event) => open(event.currentTarget.value || null)}
			>
				<option value="">すべてのプロジェクト</option>
				{folders.map((item) => (
					<option key={item.id} value={item.id} title={item.root}>
						{item.name}
						{item.available ? "" : "（利用不可）"}
					</option>
				))}
			</select>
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
	register,
	retire,
}: {
	folder?: Folder;
	disabled: boolean;
	register(root: string): Promise<boolean>;
	retire(id: string): void;
}) {
	const [path, setPath] = useState("");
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
					if (path.trim() && (await register(path.trim()))) setPath("");
				}}
			>
				<label>
					Git リポジトリの絶対パス
					<input
						type="text"
						value={path}
						disabled={disabled}
						onChange={(event) => setPath(event.target.value)}
						maxLength={4096}
					/>
				</label>
				<Button type="submit" disabled={disabled || !path.trim()}>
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
					<label>
						フォルダーを追加
						<select
							value={addition}
							onChange={(event) => setAddition(event.target.value)}
							disabled={disabled}
						>
							<option value="">選択してください</option>
							{choices.map(({ id, name }) => (
								<option key={id} value={id}>
									{name}
								</option>
							))}
						</select>
					</label>
					<Button type="submit" disabled={!addition || disabled}>
						追加
					</Button>
				</form>
			)}
		</details>
	);
}
