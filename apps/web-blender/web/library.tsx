import { useQuery } from "@tanstack/react-query";
import type { useAction } from "@eumenes/artifact-ui";
import { useState, useEffect, useRef } from "react";
import type { createTransport } from "../../../client/transport";
import type { BlenderResource, StudioData } from "./view";
type Size = { size: number[] | null };
type Project = Size & {
	id: number;
	latest: number;
	title: string;
	version: number;
	updatedAt: string;
};
type Old = Size & {
	id: string;
	version: number;
	revision: number;
	title: string;
	draft: boolean;
	project?: number;
	updatedAt: number;
	parts: number;
};
type History = Size & { revision: number; title: string; createdAt: string };
type OldVersion = Size & { version: number; title: string; createdAt: number };
type Original = {
	title: string;
	source: string;
	inspect: {
		parts: {
			name: string;
			size: number[];
			watertight: boolean;
			volume: number;
		}[];
	} | null;
};
type Send = ReturnType<typeof useAction>["send"];
const empty: Old[] = [];
export function useLibrary(
	api: ReturnType<typeof createTransport>,
	identity: unknown,
	visible: boolean,
	conversation: string,
	scene: string | undefined,
	projects: Project[] | undefined,
	epoch: number | undefined,
	focused: string | undefined,
) {
	const call = async <T,>(url: string, signal: AbortSignal) =>
		(await (await api.call(`/api/web-blender/${url}`, { signal })).json()) as T;
	const suffix = `conversation=${encodeURIComponent(conversation)}`;
	const key = ["blender-library", identity, scene, conversation];
	const old = useQuery({
		queryKey: [
			"blender-library",
			identity,
			"index",
			scene,
			conversation,
			epoch,
			focused,
		],
		enabled: visible,
		queryFn: ({ signal }) =>
			call<{ rows: Old[]; reference?: Old; imports: StudioData["candidates"] }>(
				`legacy?${suffix}${focused ? "&reference=" + encodeURIComponent(focused) : ""}`,
				signal,
			),
		retry: false,
	});
	return {
		projects: projects ?? [],
		old: old.data?.rows ?? empty,
		reference: old.data?.reference,
		imports: old.data?.imports ?? [],
		key,
		focused,
		epoch,
		error: old.isError,
		refresh: old.refetch,
		versions: (id: number, before: number | undefined, signal: AbortSignal) =>
			call<History[]>(
				`${scene}/projects/${id}${before ? `?before=${before}` : ""}`,
				signal,
			),
		oldVersions: (id: string, signal: AbortSignal) =>
			call<OldVersion[]>(`legacy/${id}?${suffix}`, signal),
		original: (entry: Old, n: number, signal: AbortSignal) =>
			call<Original>(
				`legacy/${entry.id}?${suffix}&draft=${entry.draft}&version=${n}`,
				signal,
			),
		thumbnail: async (revision: number, signal: AbortSignal) => {
			const pin = await call<{ glbHash: string }>(
				`${scene}/version/${revision}`,
				signal,
			);
			return (
				await api.call(
					`/api/web-blender/${scene}/revision/${revision}/png?hash=${pin.glbHash}`,
					{ signal },
				)
			).blob();
		},
	};
}
export type LibraryPort = ReturnType<typeof useLibrary>;
function Preview({ port, revision }: { port: LibraryPort; revision: number }) {
	const image = useRef<HTMLImageElement>(null);
	const data = useQuery({
		queryKey: [...port.key, "thumbnail", revision],
		queryFn: ({ signal }) => port.thumbnail(revision, signal),
		staleTime: Infinity,
		retry: false,
	});
	useEffect(() => {
		if (!data.data || !image.current) return;
		const src = URL.createObjectURL(data.data);
		image.current.src = src;
		return () => URL.revokeObjectURL(src);
	}, [data.data]);
	return data.data ? (
		<img ref={image} loading="lazy" alt={`r${revision} の四面図`} />
	) : null;
}
const size = (v: Size) =>
	v.size
		? v.size.map((n) => Number(n.toFixed(3))).join(" × ") + " mm"
		: "寸法未取得";
const date = (v: number | string) =>
	new Date(
		typeof v === "number" ? v : v.replace(" ", "T") + "Z",
	).toLocaleString("ja-JP");
function download(source: string, file: string) {
	const url = URL.createObjectURL(
		new Blob([source], { type: "text/plain;charset=utf-8" }),
	);
	const a = document.createElement("a");
	a.href = url;
	a.download = file;
	a.click();
	setTimeout(() => URL.revokeObjectURL(url), 30000);
}
type Act = (
	action: string,
	id?: string,
	version?: number,
	more?: Record<string, string>,
) => void;
function OldVersions({
	entry,
	port,
	act,
	busy,
	active,
}: {
	entry: Old;
	port: LibraryPort;
	act: Act;
	busy: boolean;
	active?: number;
}) {
	const [chosen, choose] = useState(entry.version);
	const all = useQuery({
		queryKey: [...port.key, entry.id, "versions"],
		queryFn: ({ signal }) => port.oldVersions(entry.id, signal),
		enabled: !entry.draft,
	});
	const original = useQuery({
		queryKey: [...port.key, entry.id, chosen],
		queryFn: ({ signal }) => port.original(entry, chosen, signal),
		retry: false,
	});
	const value = original.data;
	return (
		<section>
			<strong>{entry.draft ? "未保存の下書き" : "移行前の保存版"}</strong>
			{!entry.draft && (
				<select
					aria-label="移行前の保存版"
					value={chosen}
					onChange={(e) => choose(Number(e.target.value))}
				>
					{all.data?.map((v) => (
						<option key={v.version} value={v.version}>
							保存版{v.version} · {v.title} · {date(v.createdAt)} · {size(v)}
						</option>
					))}
				</select>
			)}
			{original.isError || all.isError ? (
				<p role="alert">保存版を取得できません。</p>
			) : value ? (
				<>
					<p>
						{value.inspect?.parts.map((p) => (
							<span key={p.name}>
								{p.name} · {size(p)} · {p.watertight ? "水密" : "非水密"}
								<br />
							</span>
						))}
					</p>
					<details>
						<summary>保存時の原稿と実測</summary>
						<pre>{value.source}</pre>
						<pre>{JSON.stringify(value.inspect, null, 2)}</pre>
					</details>
					<div className="wb-row">
						<button
							type="button"
							onClick={() => download(value.source, `model-v${chosen}.forma`)}
						>
							原稿
						</button>
						<button
							type="button"
							onClick={() =>
								download(
									JSON.stringify(value.inspect, null, 2),
									`model-v${chosen}.json`,
								)
							}
						>
							実測
						</button>
						<button
							className="wb-primary"
							type="button"
							disabled={busy || (!!entry.project && entry.project !== active)}
							onClick={() =>
								act("import", entry.id, chosen, { draft: String(entry.draft) })
							}
						>
							再検査して候補を作る
						</button>
					</div>
					{entry.project && entry.project !== active ? (
						<small>先にこの作品の編集を再開してください。</small>
					) : (
						<small>
							検査後、変更候補で比較・採用できます。元の原稿は残ります。
						</small>
					)}
				</>
			) : (
				<p>保存版を読み込んでいます。</p>
			)}
		</section>
	);
}
function ProjectVersions({
	port,
	project,
	data,
	act,
	busy,
}: {
	port: LibraryPort;
	project: Project;
	data: BlenderResource;
	act: Act;
	busy: boolean;
}) {
	const [before, page] = useState<number>();
	const [chosen, choose] = useState(project.latest);
	const history = useQuery({
		queryKey: [...port.key, project.id, project.latest, before],
		queryFn: ({ signal }) => port.versions(project.id, before, signal),
	});
	const entries = history.data ?? [];
	const selected = entries.find((h) => h.revision === chosen) ?? entries[0];
	const current = project.id === data.scene.projectId && !data.archived;
	return (
		<section>
			<div className="wb-row">
				{history.isError ? <p role="alert">履歴を取得できません。</p> : null}
				{selected && (
					<>
						<select
							aria-label="作品の保存版"
							value={selected.revision}
							onChange={(e) => choose(Number(e.target.value))}
						>
							{entries.map((v) => (
								<option key={v.revision} value={v.revision}>
									r{v.revision} · {v.title} · {date(v.createdAt)} · {size(v)}
								</option>
							))}
						</select>
						<button
							type="button"
							onClick={() => data.show(`version-${selected.revision}`)}
						>
							この版を表示
						</button>
						{current && selected.revision !== project.latest && (
							<button
								type="button"
								disabled={busy}
								onClick={() => {
									if (
										window.confirm(
											`r${selected.revision} を新しい版として復元しますか？`,
										)
									)
										act("restore", String(project.id), selected.revision);
								}}
							>
								この版に戻す
							</button>
						)}
						{!current && (
							<button
								type="button"
								disabled={busy}
								onClick={() => act("open", String(project.id), project.latest)}
							>
								最新版で編集を再開
							</button>
						)}
					</>
				)}
				{entries.length === 50 && (
					<button type="button" onClick={() => page(entries.at(-1)?.revision)}>
						以前の版
					</button>
				)}
				{before && (
					<button type="button" onClick={() => page(undefined)}>
						最新の履歴
					</button>
				)}
			</div>
		</section>
	);
}
export function Library({
	port,
	data,
	busy,
	send,
}: {
	port: LibraryPort;
	data?: BlenderResource;
	busy: boolean;
	send: Send;
}) {
	const [opened, setOpen] = useState(!!port.focused || !data);
	const [selected, select] = useState(port.focused);
	const [limit, more] = useState(12);
	const act: Act = (action, id, version, extra) => {
		if (!data || busy) return;
		void send("blender-project", {
			action,
			sceneId: data.scene.sceneId,
			baseRevision: String(data.scene.revision),
			viewId: data.viewId,
			...(id ? { id } : {}),
			...(version ? { version: String(version) } : {}),
			...extra,
		});
	};
	const p = port.projects;
	const old = port.old;
	const rows = [
		...p.map((project) => ({
			project,
			entry: old.find((e) => e.project === project.id && !e.draft),
		})),
		...old
			.filter((e) => e.draft || !e.project)
			.map((entry) => ({ project: undefined, entry })),
	];
	const visibleItem = selected
		? rows.find(
				(r) => r.entry?.id === selected || String(r.project?.id) === selected,
			)
		: rows[0];
	const historical =
		!visibleItem && port.reference && selected === port.reference.id
			? port.reference
			: undefined;
	const picked =
		visibleItem ??
		(historical ? { entry: historical, project: undefined } : undefined);
	const item = picked?.project ?? picked?.entry;
	const id = item ? String(item.id) : "";
	const version = picked?.project?.version ?? picked?.entry?.revision;
	const draft = picked?.entry?.draft;
	return (
		<section className="wb-library">
			<div className="wb-row">
				<button
					type="button"
					aria-expanded={opened}
					onClick={() => setOpen(!opened)}
				>
					作品一覧（{rows.length}）
				</button>
				{data && (
					<button
						type="button"
						disabled={busy}
						onClick={() => {
							const title = window.prompt("新しい作品名")?.trim();
							if (title) act("create", undefined, undefined, { title });
						}}
					>
						新規作成
					</button>
				)}
				{data?.archived && (
					<small>操作するには「作業を再開」を選んでください。</small>
				)}
			</div>
			{port.error && <div role="alert">以前の作品を取得できません。</div>}
			{opened && (
				<div className="wb-shelf">
					<nav aria-label="作品">
						{rows.slice(0, limit).map((row) => {
							const v = row.project ?? row.entry;
							return v ? (
								<button
									type="button"
									key={v.id}
									aria-pressed={v === item}
									onClick={() => select(String(v.id))}
								>
									{row.project && (
										<Preview
											key={row.project.latest}
											port={port}
											revision={row.project.latest}
										/>
									)}
									<span>
										<strong>{v.title || "無題の3Dモデル"}</strong>
										<small>
											{row.project
												? `r${row.project.latest}`
												: row.entry?.draft
													? "下書き"
													: `保存版${row.entry?.version} · ${row.entry?.parts} 部品`}{" "}
											· {date(v.updatedAt)}
										</small>
										<small>{size(v)}</small>
									</span>
								</button>
							) : null;
						})}
						{rows.length > limit && (
							<button type="button" onClick={() => more((n) => n + 12)}>
								さらに表示
							</button>
						)}
					</nav>
					{item && picked ? (
						<div key={id}>
							<h4>{item.title || "無題の3Dモデル"}</h4>
							{historical && (
								<p>一覧から削除した作品です。原稿と実測を確認できます。</p>
							)}
							{picked.project && data && (
								<ProjectVersions
									port={port}
									project={picked.project}
									data={data}
									act={act}
									busy={busy}
								/>
							)}
							{picked.entry && (
								<OldVersions
									entry={picked.entry}
									port={port}
									act={act}
									busy={busy || !!historical}
									active={data?.scene.projectId}
								/>
							)}
							{!draft && data && !historical && (
								<div className="wb-row">
									<button
										type="button"
										disabled={busy}
										onClick={() => {
											const title = window.prompt("作品名", item.title)?.trim();
											if (title)
												act(
													picked.project ? "rename" : "renameOld",
													id,
													version,
													{ title },
												);
										}}
									>
										名前を変更
									</button>
									<button
										type="button"
										disabled={
											busy || picked.project?.id === data.scene.projectId
										}
										onClick={() => {
											if (
												window.confirm(
													`「${item.title}」を一覧から削除しますか？ 保存版は保全されます。`,
												)
											)
												act(
													picked.project ? "delete" : "deleteOld",
													id,
													version,
												);
										}}
									>
										削除
									</button>
								</div>
							)}
						</div>
					) : (
						<p>
							{selected
								? "作品を選んで、保存版や実測を確認できます。"
								: "保存した作品はありません。"}
						</p>
					)}
				</div>
			)}
		</section>
	);
}
