export function visualGenerationPrompt({
  imagePrompt,
  sharedArtDirection,
  artDirectionOverride,
}: {
  imagePrompt: string;
  sharedArtDirection?: string;
  artDirectionOverride?: string;
}) {
  const direction = artDirectionOverride ?? sharedArtDirection;
  return [
    ...(direction ? [direction] : []),
    imagePrompt,
    'Cinematic portrait framing with the subject in the central 80%. No text or logos.',
  ].join(' ');
}
