import { Button, Modal } from "../../design-system";
import { imageContentUrl } from "../../media/use-image-library";

export function CloudImagePreview({
	id,
	close,
}: {
	id: string;
	close(): void;
}) {
	const url = imageContentUrl(id);
	return (
		<Modal
			open
			onOpenChange={(open) => {
				if (!open) close();
			}}
			title="生成した画像"
			draggable={false}
		>
			<img className="scratch-viewer-image" src={url} alt="生成した画像" />
			<Button asChild variant="secondary">
				<a href={url} download>
					ダウンロード
				</a>
			</Button>
		</Modal>
	);
}
