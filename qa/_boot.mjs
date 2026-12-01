// harness boot: the product page has no UI; ?dev=1 adds the developer panel, sensors=0/live=0 keep runs hermetic
export const withFlags = (url, flags = 'dev=1&sensors=0&live=0') => url + (url.includes('?') ? '&' : '?') + flags;
