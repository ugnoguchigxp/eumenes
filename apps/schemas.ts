import {
	blenderProjectForm,
	blenderProject,
	blenderProposeV2,
	blenderManualForm,
	blenderReviewForm,
	blenderManual,
	blenderReview,
	blenderCandidate,
	blenderPropose,
} from "./web-blender/domain/contracts";
import { chessPlay } from "./chess/domain/contracts/play";
import { othelloPlay } from "./othello/domain/contracts/play";

/**
 * The apps' tool input validators, added to the host's repository validators (`builtin:<key>`). A tool's input must
 * be a repository validator, and a stored tool revision keeps its key, so the keys never change. Only zod schemas
 * are imported here: the host's contracts read this without loading any app.
 */
export const appValidators = {
	blenderProjectForm,
	blenderProject,
	blenderProposeV2,
	blenderManualForm,
	blenderReviewForm,
	blenderManual,
	blenderReview,
	blenderPropose,
	blenderCandidate,
	othelloPlay,
	chessPlay,
};
