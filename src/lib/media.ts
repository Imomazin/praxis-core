/** Poster frame for an ambient scenario video (extracted at build time from the owner-supplied videos). */
export const posterFor = (video?: string) => (video ? video.replace('/media/scenarios/', '/media/posters/').replace(/\.mp4$/, '.jpg') : '/media/posters/ambient-02.jpg');
