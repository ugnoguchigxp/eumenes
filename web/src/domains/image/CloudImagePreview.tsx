import { useState } from "react";
import { Button, Modal } from "../../design-system";
import { imageContentUrl } from "../../media/use-image-library";

function CloudImageContent({ url }: { url: string }) {
	const [failed, setFailed] = useState(false);
	if (failed) return <p role="alert">画像を読み込めませんでした。</p>;
	return (
		<>
			<img
				className="scratch-viewer-image"
				src={url}
				alt="生成した画像"
				onError={() => setFailed(true)}
			/>
			<Button asChild variant="secondary">
				<a href={url} download>
					ダウンロード
				</a>
			</Button>
		</>
	);
}

export function CloudImagePreview({
	id,
	close,
}: {
	id: string;
	close(): void;
}) {
	return (
		<Modal
			open
			onOpenChange={(open) => {
				if (!open) close();
			}}
			title="生成した画像"
			draggable={false}
		>
			<CloudImageContent key={id} url={imageContentUrl(id)} />
		</Modal>
	);
}
