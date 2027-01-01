import type { ReactNode } from "react";
import type { WalkArea } from "../../../domains/avatar";

const waves = (
	<path d="M3 19c1.5-1.3 3-1.3 4.5 0s3 1.3 4.5 0 3-1.3 4.5 0 3 1.3 4.5 0" />
);

/** What each area of the walk's places is known by (./TrainIcons.tsx draws them). */
export const areaShapes: Record<Exclude<WalkArea, "auto">, ReactNode> = {
	omote: (
		<path d="M2 10 6 4h12l4 6M4 10h16v11H4zM4 14h16m-12-4v4m4-4v4m4-4v4M10 21v-5h4v5" />
	),
	wells: (
		<path d="M3 7 12 2l9 5M6 7v7m12-7v7M3 14h18l-2 7H5zM12 6v4m-2 0h4v3h-4z" />
	),
	// Nature: a cliff over the waves; a brook between two slopes; grass on a hill; peaks.
	seaside: (
		<path d="M2.5 7h5.5c1.2 0 1.8 1 2 3l1 9.5M13 13.5c1.4-1.2 2.8-1.2 4.2 0s2.8 1.2 4.3 0M13.5 18.5c1.4-1.2 2.7-1.2 4 0s2.7 1.2 4 0" />
	),
	valley: (
		<path d="M2.5 5 9 18M21.5 5 15 18M12 8.5c-1.5 2 1.5 3.5 0 5.5s-1 4 0 6" />
	),
	highland: (
		<path d="M2.5 18.5c5-4.5 14-4.5 19 0M8 14.5V8M5.5 10.5 8 13l2.5-2.5M16 14.5V8M13.5 10.5 16 13l2.5-2.5" />
	),
	mountain: (
		<path d="M2.5 19.5 9 6.5l4.2 7.5 2.3-3.5 6 9ZM6.8 11 9 12.5l2.2-1.5" />
	),

	// The megacity: upright boards; a road under another; a line from house to house; a stall; a bridge; a vault; a train.
	neon: (
		<path d="M5.5 4H11v11H5.5zM14 7.5h4.5v10.5H14zM8.2 7v5M16.2 10.5V15M3 21h18" />
	),
	avenue: (
		<path d="M9.5 10 4 20.5M14.5 10 20 20.5M12 11.5v2M12 16.5v3M2.5 4.5h19M2.5 7h19M6 7v5M18 7v5" />
	),
	backstreet: (
		<path d="M3 20.5V4h5v16.5M16 20.5V7h5v13.5M5.5 8v2M5.5 14v2M18.5 11v2M8 8.5c2.2 2 5.8 2 8 0M11 10v3h2v-3M2 20.5h20" />
	),
	market: (
		<path d="M4 9.5h16L18 4.5H6zM5.5 9.5v11M18.5 9.5v11M5.5 14.5h13M9.3 9.5V12M14.7 9.5V12" />
	),
	quay: (
		<>
			<path d="M2.5 13.5c5-6.5 14-6.5 19 0M7 10v5M12 8.6V15M17 10v5" />
			{waves}
		</>
	),
	arcade: (
		<path d="M3.5 20.5V12a8.5 8.5 0 0 1 17 0v8.5M7.5 20.5V14h-4M16.5 20.5V14h4M7.5 11.5a4.5 4.5 0 0 1 9 0M12 3.5V7" />
	),
	station: (
		<path d="M7 3.5h10a2 2 0 0 1 2 2V15a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2ZM5 11h14M8.7 14h.1M15.2 14h.1M9 17l-2 3.5M15 17l2 3.5" />
	),

	// The old town: a shop's window; gate behind gate; houses up a hill; a glasshouse; arches over water.
	galerie: (
		<path d="M5 20.5V11a7 7 0 0 1 14 0v9.5M5 12h14M12 4v16.5M3 20.5h18" />
	),
	portes: (
		<path d="M3 20.5V12a9 9 0 0 1 18 0v8.5M7 20.5V13a5 5 0 0 1 10 0v7.5M10.7 20.5v-7a1.3 1.3 0 0 1 2.6 0v7" />
	),
	ruelle: (
		<path d="M2.5 20.5 21.5 14M4.5 19.8V11l3-2.8 3 2.8v6.7M13.5 16.7V7.5l3-2.8 3 2.8v7.2" />
	),
	place: (
		<path d="M3.5 19.5a8.5 8.5 0 0 1 17 0ZM12 11v8.5M7.7 12.2c1 2 1.5 4.6 1.5 7.3M16.3 12.2c-1 2-1.5 4.6-1.5 7.3M12 11V7.5M10.3 7.5h3.4" />
	),
	quai: (
		<>
			<path d="M2.5 5h19M4.5 15v-4.5a3.2 3.2 0 0 1 6.4 0V15M13.1 15v-4.5a3.2 3.2 0 0 1 6.4 0V15" />
			{waves}
		</>
	),

	// The station: up and down; a planet in a window; a home; a bag; a works; a bolt; a sprout; a drop; a fish; a tree; two sheets of water; a cross.
	lift: <path d="M6 3.5h12v17H6zM9.5 10.5l2.5-3 2.5 3M9.5 13.5l2.5 3 2.5-3" />,
	view: (
		<>
			<path d="M3 4.5h18v15H3zM8.8 15.6c3.4.4 6.8-1.4 9.4-5.2M6.5 8h.1" />
			<circle cx="13.5" cy="13" r="3.2" />
		</>
	),
	homes: <path d="M4 20.5V12l8-7.5 8 7.5v8.5zM9.5 20.5V15h5v5.5" />,
	shops: <path d="M5.5 8.5h13l1 12h-15zM9 11.5V7a3 3 0 0 1 6 0v4.5" />,
	works: (
		<path d="M3 20.5V10l5.5 3.5V10l5.5 3.5V4h4l2 16.5zM7 17h2M12.5 17h2" />
	),
	engine: (
		<>
			<circle cx="12" cy="12" r="9" />
			<path d="M13 6.5 8.5 13h3.2L11 17.5l4.5-6.5h-3.2z" />
		</>
	),
	farm: (
		<path d="M4 20.5h16M12 20.5V11M12 13.5c0-3.5-2.3-5.2-6.8-5.2 0 3.8 2.3 5.2 6.8 5.2ZM12 11c0-3.8 2.3-6 6.8-6 0 4.2-2.3 6-6.8 6Z" />
	),
	water: (
		<path d="M12 3.5c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11ZM9.2 14.5a2.8 2.8 0 0 0 2.8 2.8" />
	),
	aquaria: (
		<path d="M3 12c3-5 9.8-6 14-1.3L21 7.5v9l-4-3.2C12.8 18 6 17 3 12ZM7.8 11.2h.1" />
	),
	woods: (
		<path d="M12 21v-9.5M12 3a5.2 5.2 0 0 1 5 6.8A3.6 3.6 0 0 1 15 16.5H9a3.6 3.6 0 0 1-2-6.7A5.2 5.2 0 0 1 12 3ZM12 14.5l2.5-2.3" />
	),
	waterwall: (
		<path d="M3 4h6v16H3zM15 4h6v16h-6zM6 8v.1M6 12.5v.1M6 16.5v.1M18 10v.1M18 14.5v.1M11 20h2" />
	),
	clinic: <path d="M9.5 4h5v5.5H20v5h-5.5V20h-5v-5.5H4v-5h5.5z" />,

	// The ship: a walk between rails; a spanner; two barrels; the great window over a desk; a claw over a heap.
	gantry: (
		<path d="M9.5 9 3 20.5M14.5 9 21 20.5M2.5 13l7-7.5M21.5 13l-7-7.5M5.5 10v6M18.5 10v6" />
	),
	floor: (
		<path d="M19.8 7.8a4.6 4.6 0 0 1-6 5.3l-6.5 6.5a2 2 0 0 1-2.9-2.9l6.5-6.5a4.6 4.6 0 0 1 5.3-6l-2.7 2.9.6 2.2 2.3.7z" />
	),
	guns: (
		<path d="M3 19.5h13M5 19.5v-3.5a4.5 4.5 0 0 1 9 0v3.5M12 11.7l8.5-5M13.6 14.3l8.5-5" />
	),
	command: <path d="M2.5 4.5h19L19 13H5zM12 4.5V13M6 20.5l1.2-4h9.6l1.2 4z" />,
	scrap: (
		<path d="M12 2.5v3.5M8.5 6h7M8.5 6 6.5 10l2 3M15.5 6l2 4-2 3M2.5 20.5h19l-3-3.5-3 1-3.5-2.5L8.5 18l-3-1z" />
	),

	// The temple's gardens: a roofed gate over a path of stones; a stone in raked sand, seen between a veranda's posts;
	// slabs of stone over water; roofs over roofs; canes and their leaves; a trunk with a rope of straw round it.
	gate: (
		<path d="M2.5 8.5 5.5 4h13l3 4.5zM6 8.5v12M18 8.5v12M6 11.5h12M10.5 14.5h3M9.8 17.5h4.4M9 20.5h6" />
	),
	court: (
		<path d="M2.5 3.5h19M5 3.5v17M19 3.5v17M2.5 7h19M9 14.5c.3-4.6 5.7-4.6 6 0zM8 17.5h8M8 20.5h8" />
	),
	pond: (
		<>
			<path d="M2.5 7.5h9v3h-9zM11.5 6h10v3h-10zM7 10.5V15M12.5 10.5V15M17.5 9v6" />
			{waves}
		</>
	),
	pagoda: (
		<path d="M12 1.8v3M8 7.6l4-2.8 4 2.8zM9.7 7.6v1.9M14.3 7.6v1.9M6.4 12.6l2.4-3.1h6.4l2.4 3.1zM9.2 12.6v1.9M14.8 12.6v1.9M4.8 17.6l2.8-3.1h8.8l2.8 3.1zM8.5 17.6v2.9M15.5 17.6v2.9M5 20.5h14" />
	),
	bamboo: (
		<path d="M6 3v18M9.2 3v18M6 9h3.2M6 15.5h3.2M9.2 9c1.4-3.2 4-4.8 7.8-4.8-.7 3.3-3.3 4.9-7.8 4.8ZM9.2 15.5c1.8-2.8 4.6-4 8.3-3.4-1.1 3-4 4.1-8.3 3.4ZM18 21v-5.5" />
	),
	cedars: (
		<path d="M8.6 3c.3 6.5-.3 12.5-4.1 18M15.4 3c-.3 6.5.3 12.5 4.1 18M8.2 9.5c2.5 1.4 5.1 1.4 7.6 0M7.7 12.5c2.800 1.5 5.800 1.5 8.6 0M12 13.6v2.2l1.7 1.2-1.7 1.5M2.5 21h19" />
	),

	// The house: a bed; building blocks; an open book; a sofa; a pot; a door; a clover and a drop.
	bedroom: (
		<path d="M3 19V6M3 16h18v3M21 16v-2.5a3 3 0 0 0-3-3h-7.5V16M5 12.8a1.8 1.8 0 1 0 3.6 0 1.8 1.8 0 1 0-3.6 0" />
	),
	kids: <path d="M3.5 12.5H12v8H3.5zM12 12.5h8.5v8H12zM7.8 4.5h8.4v8H7.8z" />,
	study: (
		<path d="M12 6.5C9.5 4.7 6.5 4.3 3 4.7v13.5c3.5-.4 6.5 0 9 1.8 2.5-1.8 5.5-2.2 9-1.8V4.7c-3.5-.4-6.5 0-9 1.8zM12 6.5V20" />
	),
	living: (
		<path d="M5.5 10.5V8A2.5 2.5 0 0 1 8 5.5h8A2.5 2.5 0 0 1 18.5 8v2.5M3 12.5a2 2 0 0 1 4 0V14h10v-1.5a2 2 0 0 1 4 0V18H3zM5.5 18v2M18.5 18v2" />
	),
	kitchen: (
		<path d="M5 10.5h14v6a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM2.5 12.5H5M19 12.5h2.5M4.5 8h15M12 8V5.5M10.3 5.5h3.4" />
	),
	entry: <path d="M6.5 20.5v-17h11v17M3 20.5h18M14.5 11.5V14" />,
	garden: (
		<path d="M11 21c.4-3 .4-5 0-7.5M11 13.5c-4.7.6-7-1-7-3s3.5-3.4 7 3c-3-6-1.7-9.5 0-9.5s3 3.5 0 9.5c3.5-6.4 7-5 7-3s-2.3 3.6-7 3ZM18.5 15.5c1.3 1.7 1.8 2.5 1.8 3.4a1.8 1.8 0 0 1-3.6 0c0-.9.5-1.7 1.8-3.4Z" />
	),
};
