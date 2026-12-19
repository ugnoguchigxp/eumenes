import { Button } from "@eumenes/design-system";
import { useState } from "react";
import type { EumenesClient } from "../../../../client";

type Workspace = Awaited<ReturnType<EumenesClient["projects"]["workspace"]>>;
type Folder = Workspace["folders"][number];

export function ProjectFolders({
	folders,
	folder,
	disabled,
	open,
	register,
	retire,
}: {
	folders: Workspace["folders"];
	folder?: Folder;
	disabled: boolean;
	open(id: string | null): void;
	register(root: string): Promise<boolean>;
	retire(id: string): void;
}) {
	const [path, setPath] = useState("");
	return (
		<section aria-label="プロジェクトフォルダー" className="projects-folders">
			<h2>フォルダー</h2>
			<ul>
				<li>
					<Button
						variant="ghost"
						disabled={disabled}
						aria-pressed={!folder}
						onClick={() => open(null)}
					>
						すべてのプロジェクト
					</Button>
				</li>
				{folders.map((item) => (
					<li key={item.id}>
						<Button
							variant="ghost"
							disabled={disabled}
							aria-pressed={folder?.id === item.id}
							title={item.root}
							onClick={() => open(item.id)}
						>
							{item.name}
							{item.available ? "" : "（利用不可）"}
						</Button>
					</li>
				))}
			</ul>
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
			<details>
				<summary>フォルダーを登録</summary>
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
			</details>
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
