import { createLibrary, defineComponent } from "./sdk";
import { type AppView, appViewLoaders } from "../../../apps/views";
import {
	SettingsSectionView,
	SettingsNavigationView,
	SettingsChangesView,
	SettingsDraftBarView,
} from "./settings-components";
import { z } from "zod";
import { type ComponentType, lazy, Suspense, useState } from "react";
import {
	Slides,
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@eumenes/design-system";
import {
	ComponentsView,
	ImageFrame,
	MemoryReview,
	QuestionView,
	SettingsForm,
	SmallForm,
} from "./components";
import {
	layoutSchema,
	parseRequest,
	viewRegistry,
	type ArtifactRequest,
	type Layout,
} from "./contracts";
import { TimerWorkspaceView } from "./timer-components";
import { SubtitlePreviewView } from "./subtitle-components";
import { CollectionWorkspaceView } from "./collection-components";
import {
	GroupedListView,
	TextBlockView,
	InfoCardView,
} from "./ui-composition-components";
import {
	CompositionModelProvider,
	useCompositionModel,
} from "./composition-model";
import {
	ContentImageView,
	CtaBannerView,
	FeatureCardView,
	HeroView,
	MediaCardView,
	ProductCardView,
	TestimonialView,
} from "./composition-marketing-components";
import {
	ChoiceView,
	ComparisonTableView,
	FaqView,
	NumberInputView,
	PricingCardView,
	SliderView,
	StatView,
	TimelineView,
	ToggleView,
} from "./composition-content-components";
import { DiagramView, StepperView } from "./composition-diagram-components";

type ViewProps = { request: ArtifactRequest };
/** Heavy domain workspaces and chart/formula views load on first use to keep initial artifact opens light. */
function lazyView(load: () => Promise<ComponentType<ViewProps>>) {
	const Loaded = lazy(() =>
		load().then((component) => ({ default: component })),
	);
	return function LazyView(props: ViewProps) {
		return (
			<Suspense
				fallback={<p className="aui-composition-loading">読み込み中…</p>}
			>
				<Loaded {...props} />
			</Suspense>
		);
	};
}
const dataViews = () => import("./composition-data-components");
const ChartView = lazyView(() => dataViews().then((m) => m.ChartView));
const DataTableView = lazyView(() => dataViews().then((m) => m.DataTableView));
const FormulaView = lazyView(() => dataViews().then((m) => m.FormulaView));
const CalculatorView = lazyView(() =>
	dataViews().then((m) => m.CalculatorView),
);

const MarkdownWorkspaceView = lazyView(() =>
	import("./markdown-components").then((m) => m.MarkdownWorkspaceView),
);
const TerminalWorkspaceView = lazyView(() =>
	import("./terminal-components").then((m) => m.TerminalWorkspaceView),
);
const KanbanBoardView = lazyView(() =>
	import("./kanban-components").then((m) => m.KanbanBoardView),
);
const UiStudioView = lazyView(() =>
	import("./ui-studio-components").then((m) => m.UiStudioView),
);
const RecordsWorkspaceView = lazyView(() =>
	import("./records-components").then((m) => m.RecordsWorkspaceView),
);
const DrawingWorkspaceView = lazyView(() =>
	import("./drawing-components").then((m) => m.DrawingWorkspaceView),
);
const VideoWorkspaceView = lazyView(() =>
	import("./video-components").then((m) => m.VideoWorkspaceView),
);
const Model3dWorkspaceView = lazyView(() =>
	import("./model3d-components").then((m) => m.Model3dWorkspaceView),
);
const Parametric3dWorkspaceView = lazyView(() =>
	import("./parametric3d-components").then((m) => m.Parametric3dWorkspaceView),
);
const PersonModelWorkspaceView = lazyView(() =>
	import("./person-model-components").then((m) => m.PersonModelWorkspaceView),
);
const ComputeWorkspaceView = lazyView(() =>
	import("./compute-components").then((m) => m.ComputeWorkspaceView),
);
const VectorizationWorkspaceView = lazyView(() =>
	import("./vectorization-components").then(
		(m) => m.VectorizationWorkspaceView,
	),
);
const ObjectRecognitionWorkspaceView = lazyView(() =>
	import("./object-recognition-components").then(
		(m) => m.ObjectRecognitionWorkspaceView,
	),
);
const ocrViews = () => import("./ocr-components");
const OcrMediaView = lazyView(() => ocrViews().then((m) => m.OcrMediaView));
const OcrPanelView = lazyView(() => ocrViews().then((m) => m.OcrPanelView));
const browserViews = () => import("./browser-components");
const BrowserWorkspaceView = lazyView(() =>
	browserViews().then((m) => m.BrowserWorkspaceView),
);
const BrowserSettingsView = lazyView(() =>
	browserViews().then((m) => m.BrowserSettingsView),
);
const imageViews = () => import("./image-components");
const ImageWorkspaceView = lazyView(() =>
	imageViews().then((m) => m.ImageWorkspaceView),
);
const ImageCreationView = lazyView(() =>
	imageViews().then((m) => m.ImageCreationView),
);
const ImagePreviewView = lazyView(() =>
	imageViews().then((m) => m.ImagePreviewView),
);
const ImageGalleryView = lazyView(() =>
	imageViews().then((m) => m.ImageGalleryView),
);
const mediaViews = () => import("./media-components");
const MusicWorkspaceView = lazyView(() =>
	mediaViews().then((m) => m.MusicWorkspaceView),
);
const MusicLibraryView = lazyView(() =>
	mediaViews().then((m) => m.MusicLibraryView),
);
const MusicView = lazyView(() => mediaViews().then((m) => m.MusicView));
const PlaylistView = lazyView(() => mediaViews().then((m) => m.PlaylistView));
const GenerationView = lazyView(() =>
	mediaViews().then((m) => m.GenerationView),
);
const UsageDashboardView = lazyView(() =>
	import("./usage-components").then((m) => m.UsageDashboardView),
);
/** The apps' views, each loaded on first use. */
const appRenderers = Object.fromEntries(
	(Object.keys(appViewLoaders) as AppView[]).map((view) => [
		view,
		lazyView(appViewLoaders[view]),
	]),
) as Record<AppView, ComponentType<ViewProps>>;
const AvatarMotionLabView = lazyView(() =>
	import("./avatar-components").then((m) => m.AvatarMotionLabView),
);
const ServiceTestWorkspaceView = lazyView(() =>
	import("./service-test-components").then((m) => m.ServiceTestWorkspaceView),
);
const GoogleAccountsView = lazyView(() =>
	import("./google-accounts-components").then((m) => m.GoogleAccountsView),
);
const DotsMessagingView = lazyView(() =>
	import("./dots-messaging-components").then((m) => m.DotsMessagingView),
);
const ActivityTimelineView = lazyView(() =>
	import("./activity-components").then((m) => m.ActivityTimelineView),
);
const ExternalAppLauncherView = lazyView(() =>
	import("./external-app-components").then((m) => m.ExternalAppLauncherView),
);
const workViews = () => import("./work-components");
const WorkMenuView = lazyView(() => workViews().then((m) => m.WorkMenuView));
const WorkResultView = lazyView(() =>
	workViews().then((m) => m.WorkResultView),
);
const ScheduleAgendaView = lazyView(() =>
	import("./schedule-agenda").then((m) => m.ScheduleAgendaView),
);
const renderers = {
	"markdown-workspace": MarkdownWorkspaceView,
	"external-app-launcher": ExternalAppLauncherView,
	"dots-messaging": DotsMessagingView,
	"work-menu": WorkMenuView,
	"work-result": WorkResultView,
	"schedule-agenda": ScheduleAgendaView,
	"google-accounts": GoogleAccountsView,
	"ui-studio": UiStudioView,
	"text-block": TextBlockView,
	"info-card": InfoCardView,
	"grouped-list": GroupedListView,
	hero: HeroView,
	image: ContentImageView,
	"media-card": MediaCardView,
	"product-card": ProductCardView,
	"feature-card": FeatureCardView,
	testimonial: TestimonialView,
	"cta-banner": CtaBannerView,
	"pricing-card": PricingCardView,
	"comparison-table": ComparisonTableView,
	faq: FaqView,
	timeline: TimelineView,
	stat: StatView,
	"number-input": NumberInputView,
	slider: SliderView,
	choice: ChoiceView,
	toggle: ToggleView,
	chart: ChartView,
	"data-table": DataTableView,
	formula: FormulaView,
	calculator: CalculatorView,
	diagram: DiagramView,
	stepper: StepperView,
	"object-recognition-workspace": ObjectRecognitionWorkspaceView,
	"ocr-media": OcrMediaView,
	"ocr-panel": OcrPanelView,
	"terminal-workspace": TerminalWorkspaceView,
	"kanban-board": KanbanBoardView,
	"activity-timeline": ActivityTimelineView,
	"drawing-workspace": DrawingWorkspaceView,
	"image-workspace": ImageWorkspaceView,
	"image-creation-form": ImageCreationView,
	"image-preview": ImagePreviewView,
	"image-gallery": ImageGalleryView,
	"records-workspace": RecordsWorkspaceView,
	"collection-workspace": CollectionWorkspaceView,
	"service-test-workspace": ServiceTestWorkspaceView,
	"usage-dashboard": UsageDashboardView,
	...appRenderers,
	"avatar-motion-lab": AvatarMotionLabView,
	"model3d-workspace": Model3dWorkspaceView,
	"parametric3d-workspace": Parametric3dWorkspaceView,
	"person-model-workspace": PersonModelWorkspaceView,
	"video-workspace": VideoWorkspaceView,
	"compute-workspace": ComputeWorkspaceView,
	"vectorization-workspace": VectorizationWorkspaceView,
	"browser-workspace": BrowserWorkspaceView,
	"browser-settings": BrowserSettingsView,
	"subtitle-preview": SubtitlePreviewView,
	"settings-section": SettingsSectionView,
	"settings-navigation": SettingsNavigationView,
	"settings-changes": SettingsChangesView,
	"timer-workspace": TimerWorkspaceView,
	"music-workspace": MusicWorkspaceView,
	"music-library": MusicLibraryView,
	"music-player": MusicView,
	playlist: PlaylistView,
	"generation-status": GenerationView,
	components: ComponentsView,
	"generated-image": ImageFrame,
	question: QuestionView,
	form: SmallForm,
	memory: MemoryReview,
	settings: SettingsForm,
};
type Node = ArtifactRequest | Layout;
function RegisteredView({ request }: { request: Node }) {
	if (request.view === "layout")
		return <CompositionView request={request} nested />;
	const Component = renderers[request.view];
	return <Component request={request} />;
}
/** The settings form-preview arrangements are validated to hold plain views. */
function plain(node: Node | undefined): ArtifactRequest {
	if (!node || node.view === "layout")
		throw new Error("組合せの構成が正しくありません");
	return node;
}
const keyOf = (node: Node) =>
	node.view === "layout" ? "layout" : (node.source ?? node.view);
/**
 * A layout. A nested stack/grid layout is a section: its title is shown as the section heading. The
 * outermost layout's title names the composition and stays an accessible label only.
 */
function CompositionView({
	request,
	nested = false,
}: {
	request: Layout;
	nested?: boolean;
}) {
	// The outermost layout holds the composition's shared state for all of its views.
	return nested ? (
		<ShownLayout request={request} nested />
	) : (
		<CompositionModelProvider model={request.model}>
			<ShownLayout request={request} nested={false} />
		</CompositionModelProvider>
	);
}
/** A layout with `when` shows its children only while the expression is true. */
function ShownLayout({
	request,
	nested,
}: {
	request: Layout;
	nested: boolean;
}) {
	const model = useCompositionModel();
	if (request.when && model && model.evaluate(request.when) !== true)
		return null;
	return <LayoutView request={request} nested={nested} />;
}
function LayoutView({ request, nested }: { request: Layout; nested: boolean }) {
	const [selected, setSelected] = useState("0");
	const model = useCompositionModel();
	const tabs: NonNullable<typeof request.tabs> =
		request.tabs ??
		request.children.map((child, index) => ({
			label: child.title ?? `画面 ${index + 1}`,
			children: [index],
		}));
	if (request.direction === "form-preview")
		return (
			<section
				aria-label={request.title ?? "組合せ表示"}
				className="aui-composition aui-composition-form-preview"
			>
				<SettingsSectionView
					request={plain(request.children[0])}
					supplement={<RegisteredView request={plain(request.children[1])} />}
				/>
			</section>
		);
	const heading = (
		<>
			{request.title && (
				<h2 className="aui-composition-title">{request.title}</h2>
			)}
			{request.headerChildren?.map((index) => {
				const child = request.children[index]!;
				return (
					<div
						className="aui-composition-header-child"
						key={`${index}:${keyOf(child)}`}
					>
						<RegisteredView request={child} />
					</div>
				);
			})}
		</>
	);
	if (request.direction === "slides")
		return (
			<section
				aria-label={request.title ?? "組合せ表示"}
				className="aui-composition aui-composition-slides"
				data-appearance={request.appearance}
				data-width={request.width}
			>
				<Slides
					title={nested ? request.title : undefined}
					slides={request.children
						// A scene whose `when` is false is left out rather than shown blank.
						.filter(
							(child) =>
								child.view !== "layout" ||
								!child.when ||
								!model ||
								model.evaluate(child.when) === true,
						)
						.map((child, index) => ({
							label: child.title ?? `場面 ${index + 1}`,
							content: (
								<RegisteredView
									key={`${index}:${child.view}:${keyOf(child)}`}
									request={child}
								/>
							),
						}))}
				/>
			</section>
		);
	if (request.direction === "tabs")
		return (
			<section
				aria-label={request.title ?? "組合せ表示"}
				className="aui-composition aui-composition-tabs"
			>
				{request.draftSource ? (
					<header className="aui-settings-heading ds-settings-heading">
						{heading}
						<SettingsDraftBarView source={request.draftSource} />
					</header>
				) : request.headerLayout === "inline" ? (
					<div className="aui-composition-heading">{heading}</div>
				) : (
					heading
				)}
				<Tabs value={selected} onValueChange={setSelected}>
					<TabsList aria-label={`${request.title ?? "画面"}の区分`}>
						{tabs.map((tab, index) => (
							<TabsTrigger key={index} value={String(index)}>
								{tab.label}
							</TabsTrigger>
						))}
					</TabsList>
					{tabs.map((tab, index) => (
						<TabsContent
							key={index}
							value={String(index)}
							forceMount
							hidden={selected !== String(index)}
						>
							<div className="aui-composition-tab-body">
								{tab.arrangement === "form-preview" ? (
									<SettingsSectionView
										request={plain(request.children[tab.children[0]!])}
										hideFooter={!!request.draftSource}
										supplement={
											<RegisteredView
												request={plain(request.children[tab.children[1]!])}
											/>
										}
									/>
								) : (
									tab.children.map((childIndex) => {
										const child = request.children[childIndex]!;
										return child.view === "settings-section" &&
											request.draftSource ? (
											<SettingsSectionView
												key={`${childIndex}:${child.source}`}
												request={child}
												hideFooter
											/>
										) : (
											<RegisteredView
												key={`${childIndex}:${child.view}:${keyOf(child)}`}
												request={child}
											/>
										);
									})
								)}
							</div>
						</TabsContent>
					))}
				</Tabs>
			</section>
		);
	return (
		<section
			aria-label={request.title ?? "組合せ表示"}
			className={`aui-composition aui-composition-${request.direction}`}
			data-appearance={request.appearance}
			data-gap={request.gap}
			data-width={request.width}
		>
			{nested && request.title && (
				<h3 className="aui-composition-section-title">{request.title}</h3>
			)}
			{request.children.map((child, index) => (
				<RegisteredView
					key={`${index}:${child.view}:${keyOf(child)}`}
					request={child}
				/>
			))}
		</section>
	);
}
export const artifactLibrary = createLibrary({
	id: "eumenes-artifact-v1",
	components: [
		...Object.values(viewRegistry).map((definition) =>
			defineComponent({
				name: definition.name,
				description: definition.label,
				props: z.object({ request: definition.schema }),
				component: ({ props }) => (
					<RegisteredView request={parseRequest(props.request)} />
				),
			}),
		),
		defineComponent({
			name: "Composition",
			description: "登録済みの表示を並べる",
			props: z.object({ request: layoutSchema }),
			component: ({ props }) => (
				<CompositionView request={layoutSchema.parse(props.request)} />
			),
		}),
	],
});
