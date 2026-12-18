import {
	acceptedEmotion,
	type AvatarMotion,
	type DeliveryEmotion,
	type SpeechDelivery,
} from "../../../../../api/domains/delivery/contracts";

export type AvatarCue = {
	key: string;
	motion: AvatarMotion;
	emotion?: DeliveryEmotion;
	/** The tone the voice is spoken in; it shapes the ribbons' movement behind the figure. */
	tone?: SpeechDelivery["tone"];
	/** An utterance or playback identity shared by its audio clauses. */
	gestureKey?: string;
	/** The run whose answer is being read; an answer of the same run may replace the emotion. */
	runId?: string;
	speaking?: boolean;
	/** Presentation strength, independent of classifier confidence. */
	intensity?: number;
};

export function deliveryAvatarCue(
	key: string,
	delivery?: SpeechDelivery,
): AvatarCue {
	const emotion = delivery ? acceptedEmotion(delivery) : null;
	return {
		key,
		motion: delivery?.motion ?? "neutral",
		...(emotion ? { emotion } : {}),
		...(delivery ? { tone: delivery.tone } : {}),
	};
}
