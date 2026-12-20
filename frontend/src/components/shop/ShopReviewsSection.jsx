import React from 'react';
import { ArrowTopRightOnSquareIcon, StarIcon } from '@heroicons/react/24/outline';
import {
  GlassBottomSheetModal,
  GlassModalBody,
  GlassModalHeader
} from '../ui/GlassModal';
import { formatCount, formatDate, formatRatingLabel } from './shopProfileHelpers';
import { resolveUserProfileImage } from '../../utils/userAvatar';

function ReviewMedia({ media }) {
  if (!media?.url) return null;
  const style = 'mt-2 max-h-56 max-w-full rounded-xl bg-neutral-100 object-contain';
  return media.kind === 'video'
    ? <video src={media.url} playsInline controls preload="none" className={style} />
    : <a href={media.url} target="_blank" rel="noopener noreferrer">
        <img src={media.url} loading="lazy" alt="Photo de l’avis" className={style} />
      </a>;
}

function focusReview(node) {
  if (node) requestAnimationFrame(() => {
    if (node.isConnected) node.scrollIntoView({ block: 'center', behavior: 'instant' });
  });
}

export default function ShopReviewsSection({
  focusReviewId,
  ratingCount,
  ratingAverage,
  ratingDistribution,
  recentReviews,
  userScopeId,
  currentUserReview,
  showReviewForm,
  setIsEditingReview,
  reviewForm,
  setReviewForm,
  reviewSuccess,
  reviewError,
  onSubmitReview,
  reviewPending,
  user,
  showCommentsModal,
  setShowCommentsModal,
  allCommentsQuery,
  t
}) {
  const ownCommentExists = Boolean(currentUserReview?.comment?.trim());

  return (
    <section className="overflow-hidden rounded-none bg-white px-4 py-3.5 shadow-sm sm:rounded-2xl sm:ring-1 sm:ring-gray-200 dark:bg-neutral-950 dark:ring-neutral-800" id="reviews">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[17px] font-black text-gray-900 dark:text-white">
          {t('shop_profile.reviews', 'Avis clients')}
        </h2>
        <button
          type="button"
          onClick={() => setShowCommentsModal(true)}
          className="inline-flex min-h-11 items-center gap-1.5 px-2 text-[13px] font-bold text-[#FF5000] transition dark:text-orange-300"
        >
          <span>{t('shop_profile.view_all', 'Voir tout')}</span>
          <ArrowTopRightOnSquareIcon className="h-[13px] w-[13px]" />
        </button>
      </div>

      {/* Rating summary */}
      {ratingCount > 0 && (
        <div className="mt-4 flex items-center gap-4 border-b border-gray-100 pb-4 dark:border-neutral-800">
          <div className="text-center">
            <p className="text-4xl font-black text-[#FF3D00] dark:text-[#FF6A00]">{formatRatingLabel(ratingAverage)}</p>
            <div className="mt-1 flex items-center justify-center gap-0.5">
              {[1, 2, 3, 4, 5].map((star) => (
                <StarIcon
key={star}
                  
                  className={`h-[13px] w-[13px] ${star <= Math.round(ratingAverage)
                      ? 'fill-[var(--shop-color)] text-[var(--shop-color)]'
                      : 'text-gray-200 dark:text-neutral-700'}`} />
              ))}
            </div>
            <p className="mt-0.5 text-[11px] text-gray-400">
              {formatCount(ratingCount)} {t('shop_profile.reviews_count', 'avis')}
            </p>
          </div>
          <div className="flex-1 space-y-1">
            {[5, 4, 3, 2, 1].map((bar) => {
              const count = ratingDistribution?.[bar - 1] ?? recentReviews.filter(
                (r) => Math.round(Number(r.rating || 0)) === bar
              ).length;
              const pct = ratingCount > 0 ? Math.round((count / ratingCount) * 100) : 0;
              return (
                <div key={bar} className="flex items-center gap-2 text-[11px] text-gray-500">
                  <span className="w-3 text-right">{bar}</span>
                  <StarIcon className="fill-[var(--shop-color)] text-[var(--shop-color)] h-2.5 w-2.5" />
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-neutral-800">
                    <div className="h-full rounded-full bg-[var(--shop-color)]" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="w-8">{pct}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {reviewSuccess && (
        <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-300">
          {reviewSuccess}
        </p>
      )}

      {/* Write review form */}
      {showReviewForm && (
        <form
          onSubmit={onSubmitReview}
          className="mt-4 rounded border border-gray-100 bg-gray-50 p-4 dark:border-neutral-800 dark:bg-neutral-900"
        >
          <p className="text-sm font-black text-gray-900 dark:text-white">
            {t('shop_profile.your_rating', 'Votre note')}
          </p>
          <div className="mt-2 flex gap-2">
            {[1, 2, 3, 4, 5].map((value) => (
              <button
                key={`rate-${value}`}
                type="button"
                onClick={() => setReviewForm((prev) => ({ ...prev, rating: value }))}
                className="transition hover:scale-110"
              >
                <StarIcon
className={`h-[26px] w-[26px] ${value <= Number(reviewForm.rating)
                      ? 'fill-[var(--shop-color)] text-[var(--shop-color)]'
                      : 'text-gray-300 dark:text-neutral-700'}`} />
              </button>
            ))}
          </div>
          <textarea
            value={reviewForm.comment}
            onChange={(e) => setReviewForm((prev) => ({ ...prev, comment: e.target.value }))}
            rows={4}
            className="mt-3 w-full rounded border border-gray-200 bg-white px-3 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:border-[var(--shop-color)] focus:outline-none dark:border-neutral-800 dark:bg-neutral-950 dark:text-white"
            placeholder={t('shop_profile.comment_placeholder', 'Partagez votre expérience...')}
          />
          <label className="mt-3 block text-xs font-bold">
            Photo ou vidéo publique (facultatif, 10 Mo maximum)
            <input type="file" key={reviewForm.file ? 'selected' : 'empty'}
              accept="image/jpeg,image/png,image/webp,image/heic,video/mp4,video/quicktime,video/webm"
              className="mt-1 block max-w-full text-xs file:rounded-lg file:border-0 file:p-2"
              onChange={e => {
                const file = e.target.files?.[0];
                if (file) setReviewForm(prev => ({ ...prev, file, removeMedia: false }));
              }} />
          </label>
          {reviewForm.file && <button type="button" className="min-h-10 text-xs font-bold"
            onClick={() => setReviewForm(prev => ({ ...prev, file: null }))}>
            Retirer {reviewForm.file.name}
          </button>}
          {currentUserReview?.media && !reviewForm.file && (
            <label className="mt-2 block text-xs"><input type="checkbox" checked={Boolean(reviewForm.removeMedia)}
              onChange={e => setReviewForm(prev => ({ ...prev, removeMedia: e.target.checked }))} /> Supprimer le média actuel</label>
          )}
          {reviewError && (
            <p className="mt-2 text-xs text-red-600 dark:text-red-400">{reviewError}</p>
          )}
          <button
            type="submit"
            disabled={reviewPending || !user}
            className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded bg-[var(--shop-color)] text-sm font-black text-[var(--shop-color-contrast)] transition hover:brightness-95 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {reviewPending
              ? t('shop_profile.sending', 'Envoi...')
              : currentUserReview
                ? t('shop_profile.update_review', 'Mettre à jour mon avis')
                : t('shop_profile.publish_review', 'Publier mon avis')}
          </button>
        </form>
      )}

      {!showReviewForm && ownCommentExists && (
        <div className="mt-3 flex items-center justify-between gap-2 rounded bg-emerald-50 px-3 py-2 dark:bg-emerald-500/10">
          <p className="text-sm font-medium text-emerald-700 dark:text-emerald-300">
            {t('shop_profile.review_published', 'Votre avis est publié')}
          </p>
          <button
            type="button"
            onClick={() => setIsEditingReview(true)}
            className="rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-neutral-950 dark:text-emerald-300"
          >
            {t('shop_profile.edit', 'Modifier')}
          </button>
        </div>
      )}

      {/* Review cards */}
      <div className="mt-4 space-y-3">
        {recentReviews.length > 0 ? (
          recentReviews.map((review) => {
            const isOwn =
              Boolean(userScopeId) &&
              Boolean(review?.user?._id) &&
              String(review.user._id) === String(userScopeId);
            const name = review.user?.name || review.user?.shopName || 'Utilisateur';
            const initials = name.substring(0, 2).toUpperCase();
            const avatarSrc = resolveUserProfileImage(review.user);
            return (
              <article
                key={review._id}
                className="rounded border border-gray-100 bg-gray-50 p-3 dark:border-neutral-800 dark:bg-neutral-900"
              >
                <div className="flex items-start gap-3">
                  {avatarSrc ? (
                    <img
                      src={avatarSrc}
                      alt={name}
                      className="h-9 w-9 shrink-0 rounded-full border border-neutral-200 dark:border-neutral-800 object-cover"
                    />
                  ) : (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-xs font-semibold text-amber-300 dark:bg-neutral-900">
                      {initials}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <p className="text-sm font-black text-slate-950 dark:text-white">{name}</p>
                      <div className="flex items-center gap-0.5">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <StarIcon
key={`${review._id}-${star}`}
                            
                            className={`h-[11px] w-[11px] ${star <= Number(review.rating || 0)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-neutral-300 dark:text-neutral-700'}`} />
                        ))}
                      </div>
                      <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                        {formatDate(review.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600 dark:text-neutral-400">
                      {review.verifiedPurchase && <span className="mr-2 inline-block rounded-md bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800">Achat vérifié</span>}
                      {review.comment || t('shop_profile.no_comment', 'Pas de commentaire')}
                    </p>
                    <ReviewMedia media={review.media} />
                  </div>
                  {isOwn && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingReview(true);
                        setReviewForm({
                          rating: Number(review.rating || 0),
                          comment: review.comment || ''
                        });
                      }}
                      className="shrink-0 rounded-full border border-neutral-200 dark:border-neutral-800 px-2.5 py-1 text-xs font-medium text-neutral-500 dark:text-neutral-400 transition hover:border-neutral-400 hover:text-neutral-950 dark:hover:text-white"
                    >
                      {t('shop_profile.edit', 'Modifier')}
                    </button>
                  )}
                </div>
              </article>
            );
          })
        ) : (
        <div className="rounded border border-dashed border-gray-200 bg-gray-50 px-4 py-8 text-center text-sm font-semibold text-gray-500 dark:border-neutral-800 dark:bg-neutral-900/40 dark:text-neutral-400">
            {t('shop_profile.no_reviews', 'Aucun avis publié pour le moment')}
          </div>
        )}
      </div>

      {/* All comments modal */}
      <GlassBottomSheetModal
        isOpen={showCommentsModal}
        onClose={() => setShowCommentsModal(false)}
        ariaLabel={t('shop_profile.all_reviews', 'Tous les commentaires')}
      >
        <GlassModalHeader
          title={t('shop_profile.all_reviews', 'Tous les commentaires')}
          subtitle={`${formatCount(ratingCount)} ${t('shop_profile.comments', 'commentaires')}`}
          onClose={() => setShowCommentsModal(false)}
          icon={<ArrowTopRightOnSquareIcon className="h-4 w-4" />}
        />
        <GlassModalBody className="max-h-[72vh] overflow-y-auto">
          {allCommentsQuery.isLoading && (
            <div className="space-y-3">
              {[1, 2, 3].map((item) => (
                <div key={item} className="h-20 animate-pulse rounded-xl bg-neutral-100 dark:bg-neutral-900" />
              ))}
            </div>
          )}
          {allCommentsQuery.isError && (
            <p className="rounded-xl border border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10 px-3 py-2 text-sm font-medium text-red-600 dark:text-red-400">
              {allCommentsQuery.error?.response?.data?.message ||
                t('shop_profile.comments_error', 'Impossible de charger les commentaires')}
            </p>
          )}
          {!allCommentsQuery.isLoading &&
            !allCommentsQuery.isError &&
            (allCommentsQuery.data?.length || 0) === 0 && (
              <p className="rounded-xl border border-dashed border-neutral-200 px-4 py-10 text-center text-sm text-neutral-500 dark:border-neutral-800 dark:text-neutral-400">
                {t('shop_profile.no_comments', 'Aucun commentaire pour cette boutique')}
              </p>
            )}
          {!allCommentsQuery.isLoading &&
            (allCommentsQuery.data?.length || 0) > 0 && (
              <div className="space-y-3">
                {allCommentsQuery.data.map((review) => {
                  const name =
                    review.user?.name || review.user?.shopName || 'Utilisateur';
                  const initials = name.substring(0, 2).toUpperCase();
                  const avatarSrc = resolveUserProfileImage(review.user);
                  return (
                    <article
                      key={`full-${review._id}`}
                      ref={review._id === focusReviewId ? focusReview : undefined}
                      className={`rounded-xl border border-neutral-200 bg-white p-3 dark:border-neutral-800 dark:bg-neutral-950 ${review._id === focusReviewId ? 'ring-2 ring-inset ring-orange-400' : ''}`}
                    >
                      <div className="flex items-start gap-3">
                        {avatarSrc ? (
                          <img
                            src={avatarSrc}
                            alt={name}
                            className="h-8 w-8 shrink-0 rounded-full border border-neutral-200 dark:border-neutral-800 object-cover"
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-neutral-950 text-xs font-semibold text-amber-300 dark:bg-neutral-900">
                            {initials}
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-sm font-medium text-neutral-950 dark:text-white">{name}</p>
                            <span className="text-xs text-neutral-500 dark:text-neutral-400">
                              {formatDate(review.createdAt)}
                            </span>
                          </div>
                          <div className="mt-1 flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((star) => (
                              <StarIcon
key={`${review._id}-full-${star}`}
                                
                                className={`h-[11px] w-[11px] ${star <= Number(review.rating || 0)
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-neutral-300 dark:text-neutral-700'}`} />
                            ))}
                          </div>
                          <ReviewMedia media={review.media} />
                          <p className="mt-2 text-sm leading-relaxed text-neutral-500 dark:text-neutral-400">
                            {review.verifiedPurchase && <span className="mr-2 inline-block rounded-md bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-800">Achat vérifié</span>}
                            {review.comment ||
                              t('shop_profile.no_comment', 'Pas de commentaire')}
                          </p>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          {(allCommentsQuery.hasNextPage || allCommentsQuery.isFetchNextPageError) && (
            <button type="button" disabled={allCommentsQuery.isFetching}
              className="mx-auto block min-h-11 rounded-full px-4 text-sm font-bold text-orange-700"
              onClick={() => allCommentsQuery.fetchNextPage()}>
              {allCommentsQuery.isFetching ? 'Chargement…' : allCommentsQuery.isFetchNextPageError ? 'Réessayer' : 'Voir plus d’avis'}
            </button>
          )}
        </GlassModalBody>
      </GlassBottomSheetModal>
    </section>
  );
}
