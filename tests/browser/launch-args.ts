/** What every test's browser starts with. A test that needs more adds to these: its own `args` replace the config's. */
export const launchArgs = [
	"--mute-audio",
	// Without the GPU the scenery behind the conversation takes seconds for a picture, and no click gets through.
	...(process.platform === "darwin"
		? ["--use-gl=angle", "--use-angle=metal"]
		: []),
];
