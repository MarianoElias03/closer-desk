import { offerForShare } from '$lib/server/sharedOffers.js';

// /offers/join?t=...: someone's shared offer, to add to your account (signing in first if need be)
export function load({ url, locals }) {
  const token = url.searchParams.get('t') || '';
  const offer = offerForShare(token);
  const mine = offer && locals.user ? offer.ownerId === locals.user.id : false;
  return { token, offer: offer && { name: offer.name, industry: offer.industry, packages: offer.packages, owner: offer.owner, users: offer.users }, mine };
}
