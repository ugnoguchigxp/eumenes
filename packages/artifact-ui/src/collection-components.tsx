import {
	Button,
	ConfirmModal,
	Input,
	Modal,
	type ServerDataTableProps,
} from "@eumenes/design-system";
import { Fragment, useEffect, useRef, useState } from "react";
import { useAction } from "./action";
import type {
	CollectionResource,
	CollectionRow,
	CollectionRowAction,
} from "./collection-contracts";
import { CollectionForm } from "./collection-form";
import { CollectionIndicator } from "./collection-indicator";
import { CollectionTable } from "./collection-table";
import type { ArtifactRequest } from "./contracts";
import { useArtifactRuntime } from "./runtime";

type Row = CollectionRow;
type Pending = {
	actionId: string;
	rowId: string;
	text: string;
	guard?: string;
};
type Editing = { row: Row; action: CollectionRowAction };

function CollectionSummary({
	data,
	busy,
	onAct,
}: {
	data: CollectionResource;
	busy: boolean;
	onAct: (row: Row, action: CollectionRowAction) => void;
}) {
	return (
		<div className="aui-collection-summary">
			{data.rows.length === 0 && (
				<p>{data.emptyMessage ?? "項目はありません。"}</p>
			)}
			{data.rows.map((row) => (
				<div key={row.id}>
					<dl>
						{data.columns.map((column) => (
							<div key={column.key}>
								<dt>{column.label}</dt>
								<dd>{row.cells[column.key]}</dd>
							</div>
						))}
					</dl>
					{row.actions.length > 0 && (
						<RowActions row={row} disabled={busy} onAct={onAct} />
					)}
				</div>
			))}
		</div>
	);
}

function tableColumns(
	data: CollectionResource,
	busy: boolean,
	onAct: (row: Row, action: CollectionRowAction) => void,
): ServerDataTableProps<Row>["columns"] {
	return [
		...data.columns.map((column) => ({
			id: column.key,
			header: column.label,
			accessorFn: (row: Row) => row.cells[column.key] ?? "",
			...(column.media
				? {
						enableSorting: false,
						cell: ({ row }: { row: { original: Row } }) => (
							<MediaValue row={row.original} column={column.key} />
						),
					}
				: {}),
		})),
		...(data.rows.some((row) => row.actions.length)
			? [
					{
						id: "actions",
						header: "操作",
						enableSorting: false,
						cell: ({ row }: { row: { original: Row } }) => (
							<RowActions row={row.original} disabled={busy} onAct={onAct} />
						),
					},
				]
			: []),
	];
}

function CollectionDetail({
	data,
	row,
	source,
}: {
	data: CollectionResource;
	row: Row;
	source: string;
}) {
	const detail = useArtifactRuntime().hostViews?.["collection-detail"];
	return (
		<>
			<dl>
				{data.columns.map((column) => (
					<Fragment key={column.key}>
						<dt>{column.label}</dt>
						<dd>
							{column.media ? (
								<MediaValue row={row} column={column.key} />
							) : (
								row.cells[column.key]
							)}
						</dd>
					</Fragment>
				))}
			</dl>
			{detail?.({ source, rowId: row.id })}
		</>
	);
}

const renderDetail =
	(data: CollectionResource, source: string) => (row: Row) => (
		<CollectionDetail key={row.id} data={data} row={row} source={source} />
	);

function CollectionPlainTable({
	data,
	label,
	columnMinWidths,
	busy,
	onAct,
}: {
	data: CollectionResource;
	label: string;
	columnMinWidths?: Record<string, number>;
	busy: boolean;
	onAct: (row: Row, action: CollectionRowAction) => void;
}) {
	return (
		<section
			className="aui-collection-table-scroll"
			aria-label={`${label}の表`}
			// eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- allow keyboard scrolling
			tabIndex={columnMinWidths ? 0 : undefined}
		>
			<table aria-label={label}>
				<thead>
					<tr>
						{data.columns.map((column) => (
							<th
								key={column.key}
								scope="col"
								style={
									columnMinWidths?.[column.key]
										? { minWidth: `${columnMinWidths[column.key]}em` }
										: undefined
								}
							>
								{column.label}
							</th>
						))}
						{data.rows.some((row) => row.actions.length) && (
							<th scope="col">操作</th>
						)}
					</tr>
				</thead>
				<tbody>
					{data.rows.map((row) => (
						<tr key={row.id}>
							{data.columns.map((column) => (
								<td key={column.key}>
									{column.media ? (
										<MediaValue row={row} column={column.key} />
									) : (
										row.cells[column.key]
									)}
								</td>
							))}
							{row.actions.length > 0 && (
								<td>
									<RowActions row={row} disabled={busy} onAct={onAct} />
								</td>
							)}
						</tr>
					))}
				</tbody>
			</table>
		</section>
	);
}

function RowActions({
	row,
	disabled,
	onAct,
}: {
	row: Row;
	disabled: boolean;
	onAct: (row: Row, action: CollectionRowAction) => void;
}) {
	return (
		<span className="aui-row-actions">
			{row.actions.map((action) => (
				<span key={action.actionId}>
					<Button
						type="button"
						size="sm"
						variant={action.destructive ? "outline" : "secondary"}
						disabled={disabled || action.disabled}
						aria-label={`${action.label}: ${row.cells[Object.keys(row.cells)[0] ?? ""] ?? row.id}`}
						onClick={() => onAct(row, action)}
					>
						{action.label}
					</Button>
					{action.hint && <small>{action.hint}</small>}
				</span>
			))}
		</span>
	);
}

/**
 * A media value shown on demand: nothing is fetched until the button is pressed, and the object
 * URL made for the preview is revoked when it is replaced or the row goes away.
 */
function MediaCell({ path, mime }: { path: string; mime: string }) {
	const runtime = useArtifactRuntime();
	const [state, setState] = useState<{
		url?: string;
		loading?: boolean;
		error?: string;
	}>({});
	const mounted = useRef(true);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const url = state.url;
	useEffect(
		() => () => {
			if (url) URL.revokeObjectURL(url);
		},
		[url],
	);
	const kind = mime.startsWith("image/")
		? "image"
		: mime.startsWith("audio/")
			? "audio"
			: null;
	if (!kind || !runtime.fetchMedia) return <span>表示できない形式です</span>;
	if (url)
		return kind === "image" ? (
			<img src={url} alt="" style={{ maxWidth: "12rem" }} />
		) : (
			// eslint-disable-next-line jsx-a11y/media-has-caption -- a stored recording has no captions
			<audio controls src={url} />
		);
	return (
		<span>
			<Button
				type="button"
				size="sm"
				variant="secondary"
				disabled={state.loading}
				onClick={() => {
					setState({ loading: true });
					runtime.fetchMedia!(path)
						.then((blob) => {
							if (!mounted.current) return;
							setState({ url: URL.createObjectURL(blob) });
						})
						.catch(() => {
							if (mounted.current)
								setState({ error: "読み込めませんでした。" });
						});
				}}
			>
				{kind === "image" ? "画像を表示" : "音声を再生"}
			</Button>
			{state.error && <small role="alert">{state.error}</small>}
		</span>
	);
}

function MediaValue({ row, column }: { row: Row; column: string }) {
	const media = row.media?.[column];
	return media ? (
		<MediaCell key={media.path} path={media.path} mime={media.mime} />
	) : (
		<span>{row.cells[column]}</span>
	);
}

/** A registered list editor: table, row actions with confirmation, and a create form. */
export function CollectionWorkspaceView({
	request,
}: {
	request: ArtifactRequest;
}) {
	const action = useAction(request);
	const data = action.resource;
	const collectionRequest =
		request.view === "collection-workspace" ? request : undefined;
	const [pending, setPending] = useState<Pending | null>(null);
	const [editing, setEditing] = useState<Editing | null>(null);
	const [selectedId, setSelectedId] = useState<string | null>(null);
	const [search, setSearch] = useState("");
	if (data?.kind !== "collection") return null;
	if (
		request.view === "collection-workspace" &&
		request.presentation === "indicator" &&
		request.indicator
	)
		return (
			<CollectionIndicator
				data={data}
				label={request.title ?? data.title ?? "状態"}
				indicator={request.indicator}
			/>
		);
	const catalog = collectionRequest?.presentation === "catalog" && !data.paging;
	const summary = collectionRequest?.presentation === "summary" && !data.paging;
	const table = collectionRequest?.presentation === "table";
	const tableKeys = collectionRequest?.tableColumns;
	const foundRows = data.rows.filter((row) =>
		Object.values(row.cells).some((value) =>
			value.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
		),
	);
	const selectedRow =
		foundRows.find((row) => row.id === selectedId) ?? foundRows[0];
	const busy = !!data.busy || action.pending;
	const failed = action.status === "conflict" || action.status === "rejected";
	const notice = failed ? action.message : "";
	const act = (row: Row, chosen: CollectionRowAction) => {
		// The dialog keeps the row as it was when it opened; the host compares its guard.
		if (chosen.form) setEditing({ row, action: chosen });
		else if (chosen.confirm)
			setPending({
				actionId: chosen.actionId,
				rowId: row.id,
				text: chosen.confirm,
				guard: chosen.guard,
			});
		else
			void action.send("collection-action", {
				actionId: chosen.actionId,
				rowId: row.id,
				...(chosen.guard ? { guard: chosen.guard } : {}),
			});
	};
	const columns = tableColumns(
		{
			...data,
			columns: data.columns.filter(
				(c) => !tableKeys || tableKeys.includes(c.key),
			),
		},
		busy,
		act,
	);
	return (
		<section
			className="aui-stack aui-collection-workspace"
			aria-label={data.title ?? request.title}
		>
			{request.title && <h3>{request.title}</h3>}
			{data.description && <p>{data.description}</p>}
			{summary ? (
				<CollectionSummary data={data} busy={busy} onAct={act} />
			) : catalog ? (
				<div className="aui-collection-catalog">
					<aside aria-label={`${data.title ?? request.title ?? "項目"}の一覧`}>
						<Input
							type="search"
							aria-label="一覧を検索"
							placeholder="一覧を検索"
							value={search}
							onChange={(event) => setSearch(event.target.value)}
						/>
						<div className="aui-collection-catalog-list">
							{foundRows.map((row) => (
								<button
									key={row.id}
									type="button"
									aria-pressed={selectedRow?.id === row.id}
									onClick={() => setSelectedId(row.id)}
								>
									<strong>
										{row.cells[data.columns[0]?.key ?? ""] ?? row.id}
									</strong>
									<small>
										{data.columns
											.slice(1, 3)
											.map((column) => row.cells[column.key])
											.filter(Boolean)
											.join(" · ")}
									</small>
								</button>
							))}
							{foundRows.length === 0 && (
								<p>{data.emptyMessage ?? "項目はありません。"}</p>
							)}
						</div>
					</aside>
					<div className="aui-collection-catalog-detail">
						{selectedRow ? (
							<>
								<h4>
									{selectedRow.cells[data.columns[0]?.key ?? ""] ??
										selectedRow.id}
								</h4>
								<dl>
									{data.columns.slice(1).map((column) => (
										<div key={column.key}>
											<dt>{column.label}</dt>
											<dd>
												{column.media ? (
													<MediaValue row={selectedRow} column={column.key} />
												) : (
													selectedRow.cells[column.key]
												)}
											</dd>
										</div>
									))}
								</dl>
								{selectedRow.actions.length > 0 && (
									<RowActions row={selectedRow} disabled={busy} onAct={act} />
								)}
							</>
						) : (
							<p>
								{data.rows.length
									? "一覧から項目を選択すると詳細が表示されます。"
									: "まだ登録された項目はありません。"}
							</p>
						)}
						{data.create && (
							<details className="aui-collection-create">
								<summary>{data.create.label}</summary>
								<CollectionForm
									source={action.source}
									key={selectedRow?.id ?? "empty"}
									label={data.create.label}
									fields={data.create.fields}
									initial={
										request.view === "collection-workspace" &&
										request.selectionField &&
										selectedRow
											? { [request.selectionField]: selectedRow.id }
											: undefined
									}
									busy={busy}
									onSubmit={async (values) =>
										action.send("collection-create", {
											actionId: data.create!.actionId,
											...values,
										})
									}
								/>
							</details>
						)}
					</div>
				</div>
			) : table || data.paging ? (
				<CollectionTable
					data={data}
					label={data.title ?? request.title ?? "一覧"}
					columns={columns}
					columnMinWidths={collectionRequest?.columnMinWidths}
					busy={busy}
					error={data.error}
					emptyMessage={
						data.emptyMessage ??
						(data.paging ? undefined : "項目はありません。")
					}
					detailMode={collectionRequest?.detailMode}
					detail={
						collectionRequest?.detailMode
							? renderDetail(data, action.source)
							: undefined
					}
					onQuery={(query) =>
						void action.send("collection-page", {
							pageIndex: String(query.pageIndex),
							pageSize: String(query.pageSize),
							sort: query.sort,
							desc: query.desc,
							q: query.q,
						})
					}
				/>
			) : (
				<CollectionPlainTable
					data={data}
					label={data.title ?? request.title ?? "一覧"}
					columnMinWidths={collectionRequest?.columnMinWidths}
					busy={busy}
					onAct={act}
				/>
			)}
			{!data.paging &&
				!catalog &&
				!summary &&
				!table &&
				data.rows.length === 0 && (
					<p>{data.emptyMessage ?? "項目はありません。"}</p>
				)}
			{data.error && !data.paging && !table && <p role="alert">{data.error}</p>}
			{data.create && !catalog && (
				<CollectionForm
					source={action.source}
					label={data.create.label}
					fields={data.create.fields}
					draft={data.create.draft}
					busy={busy}
					onSubmit={async (values) => {
						const ok = await action.send("collection-create", {
							actionId: data.create!.actionId,
							...values,
						});
						return ok;
					}}
				/>
			)}
			{/* A dialog shows its own refusal; it is not repeated outside. */}
			<output aria-live="polite">
				{(editing || pending) && failed ? "" : action.message || data.message}
			</output>
			<Modal
				open={!!editing}
				onOpenChange={(open) => {
					if (!open) setEditing(null);
				}}
				title={editing?.action.label}
			>
				{editing?.action.form && (
					<CollectionForm
						source={action.source}
						key={`${editing.row.id}:${editing.action.actionId}`}
						label={editing.action.label}
						fields={editing.action.form.fields}
						initial={editing.action.form.values}
						busy={busy}
						notice={notice}
						onSubmit={async (values) => {
							const ok = await action.send("collection-action", {
								actionId: editing.action.actionId,
								rowId: editing.row.id,
								...(editing.action.guard
									? { guard: editing.action.guard }
									: {}),
								...values,
							});
							if (ok) setEditing(null);
							return ok;
						}}
					/>
				)}
			</Modal>
			<ConfirmModal
				open={!!pending}
				onOpenChange={(open) => {
					if (!open) setPending(null);
				}}
				title="確認"
				description={
					pending ? `${pending.text}${notice ? `\n${notice}` : ""}` : undefined
				}
				confirmText="実行する"
				cancelText="やめる"
				variant="destructive"
				onConfirm={() => {
					// The dialog stays open when the row changed meanwhile: it says so.
					if (pending)
						void action
							.send("collection-action", {
								actionId: pending.actionId,
								rowId: pending.rowId,
								...(pending.guard ? { guard: pending.guard } : {}),
							})
							.then((ok) => {
								if (ok) setPending(null);
							});
				}}
			/>
		</section>
	);
}
