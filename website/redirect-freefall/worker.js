export default {
  fetch(request) {
    const url = new URL(request.url);
    url.hostname = 'chute.omnisyncfi.nl';
    return Response.redirect(url.toString(), 301);
  },
};
