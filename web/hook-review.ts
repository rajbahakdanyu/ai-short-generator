import type {LocalStoryboard} from '../src/local-storyboard.ts';

export type HookReview = {
  board: LocalStoryboard;
  hookAlternatives?: string[];
  hookOriginal?: string;
  hookContext?: string[];
  hookChoice?: 'current' | number;
};

export function localReviewHookIsStale(review: HookReview) {
  if (!review.hookAlternatives) return false;
  if (review.hookOriginal === undefined || !review.hookContext) return true;
  const expectedOpening =
    review.hookChoice === undefined || review.hookChoice === 'current'
      ? review.hookOriginal
      : review.hookAlternatives[review.hookChoice];
  return (
    expectedOpening === undefined ||
    review.board.scenes.length !== review.hookContext.length + 1 ||
    review.board.scenes[0]?.narration !== expectedOpening ||
    review.board.scenes.slice(1).some((scene, index) => scene.narration !== review.hookContext?.[index])
  );
}

export function localReviewNeedsHookApproval(review: HookReview) {
  return !!review.hookAlternatives && (review.hookChoice === undefined || localReviewHookIsStale(review));
}
