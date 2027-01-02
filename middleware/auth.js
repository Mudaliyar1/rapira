// Authentication middleware
const Artist = require('../models/Artist');

// Deduplicate repetitive per-request session logs (log once per session ID)
const loggedSessionIds = new Set();
const loggedFailedSessionIds = new Set();
const STATIC_ASSET_RE = /\.(js|css|png|jpe?g|gif|svg|ico|woff2?|map)$/i;

module.exports = {
  // Check if user is logged in
  isLoggedIn: (req, res, next) => {
    // Check if session exists and has user data
    if (req.session && req.session.user) {
      const sid = req.session.id;
      if (sid && !loggedSessionIds.has(sid)) {
        if (loggedSessionIds.size > 2000) loggedSessionIds.clear();
        loggedSessionIds.add(sid);
        console.log('Session check - User is logged in:', {
          email: req.session.user.email,
          role: req.session.user.role,
          sessionID: sid,
          cookieMaxAge: req.session.cookie.maxAge
        });
      }
      return next();
    }

    // Log failed session check (once per session ID, skip static/service-worker requests)
    if (!STATIC_ASSET_RE.test(req.path || '')) {
      const sid = req.session ? req.session.id : 'none';
      if (!loggedFailedSessionIds.has(sid)) {
        if (loggedFailedSessionIds.size > 2000) loggedFailedSessionIds.clear();
        loggedFailedSessionIds.add(sid);
        console.log('Session check failed - No valid session:', {
          sessionExists: !!req.session,
          hasUser: req.session && !!req.session.user,
          sessionID: sid
        });
      }
    }

    // Provide context-specific error messages
    let errorMessage = 'You must be logged in to access this page';

    // Check if this is a like action
    if (req.path.includes('/like')) {
      if (req.path.includes('/posts/')) {
        errorMessage = 'You must be logged in to like posts';
      } else if (req.path.includes('/stories/')) {
        errorMessage = 'You must be logged in to like stories';
      } else if (req.path.includes('/content/')) {
        errorMessage = 'You must be logged in to like content';
      } else {
        errorMessage = 'You must be logged in to like this';
      }
    }
    // Check if this is a follow action
    else if (req.path.includes('/follow') || req.path.includes('/unfollow')) {
      errorMessage = 'You must be logged in to follow artists';
    }
    // Check if this is a booking/purchase action
    else if (req.path.includes('/book') || req.path.includes('/purchase') || req.path.includes('/order')) {
      errorMessage = 'You must be logged in to make a purchase';
    }
    // Check if this is a payment action
    else if (req.path.includes('/payment')) {
      errorMessage = 'You must be logged in to process payments';
    }
    // Check if this is a message/chat action
    else if (req.path.includes('/message')) {
      errorMessage = 'You must be logged in to send messages';
    }

    const isApiOrFeed = req.path.startsWith('/api/') ||
      req.path.includes('/feed') ||
      req.path.includes('/check-') ||
      req.path.endsWith('/like') ||
      req.path.endsWith('/view');

    if (!req.xhr &&
      req.method === 'GET' &&
      req.accepts('html') &&
      !isApiOrFeed &&
      req.headers.accept?.indexOf('application/json') === -1) {
      const returnTo = req.originalUrl || '';
      if (returnTo && !returnTo.startsWith('/auth') && !req.session.returnTo) {
        req.session.returnTo = returnTo;
      }
    }

    req.flash('error', errorMessage);

    // For AJAX requests or API-like paths, send JSON response instead of redirect
    if (req.xhr || req.headers.accept?.indexOf('json') > -1 || isApiOrFeed) {
      return res.status(401).json({ success: false, message: errorMessage });
    }

    res.redirect('/auth/login');
  },

  // Check if user is an artist
  isArtist: (req, res, next) => {
    if (req.session.user && (req.session.user.role === 'artist' || req.session.user.role === 'admin')) {
      return next();
    }
    req.flash('error', 'You must be an artist to access this page');
    res.redirect('/');
  },

  // Clear the login error message from flash (for public auth pages)
  clearLoginError: (req, res, next) => {
    // Get current flash messages
    const flash = req.session.flash || {};

    // If there's an error message that matches the login required message, clear it
    if (flash.error && Array.isArray(flash.error)) {
      flash.error = flash.error.filter(msg => msg !== 'You must be logged in to access this page');
    } else if (flash.error === 'You must be logged in to access this page') {
      delete flash.error;
    }

    req.session.flash = flash;
    next();
  },

  // Check if user is an admin or super admin
  isAdmin: (req, res, next) => {
    if (req.session.user && (req.session.user.role === 'admin' || req.session.user.role === 'superAdmin')) {
      return next();
    }
    req.flash('error', 'You must be an admin to access this page');
    res.redirect('/');
  },

  // Check if user is a super admin
  isSuperAdmin: (req, res, next) => {
    if (req.session.user && (req.session.user.role === 'superAdmin' || (req.session.user.role === 'admin' && req.session.user.isSuperAdmin))) {
      return next();
    }
    req.flash('error', 'You must be a super admin to access this page');
    res.redirect('/admin');
  },

  // Check if admin has specific permission
  hasAdminPermission: (permission) => {
    return (req, res, next) => {
      const user = req.session.user;
      if (user && (user.role === 'admin' || user.role === 'superAdmin')) {
        if (user.role === 'superAdmin' || user.isSuperAdmin) {
          return next();
        }
        if (user.adminPermissions && user.adminPermissions.includes(permission)) {
          return next();
        }
      }
      req.flash('error', 'You do not have permission to access that section.');
      res.redirect('/admin');
    };
  },

  // Check if user is not logged in (for login/register pages)
  isNotLoggedIn: (req, res, next) => {
    // Check if session exists and has user data
    if (!req.session || !req.session.user) {
      // Log session info for debugging
      console.log('Not logged in check - User is not logged in:', {
        sessionExists: !!req.session,
        sessionID: req.session ? req.session.id : 'none'
      });
      return next();
    }

    // Log session info for already logged in users
    console.log('Not logged in check - User is already logged in:', {
      email: req.session.user.email,
      role: req.session.user.role,
      sessionID: req.session.id
    });

    // If user is already logged in, redirect to home
    res.redirect('/');
  },

  // Check if artist can create concerts (Intermediate or Established level)
  canCreateConcert: async (req, res, next) => {
    if (req.session.user && req.session.user.role === 'admin') {
      return next();
    }

    if (req.session.user && req.session.user.role === 'artist') {
      try {
        const artist = await Artist.findOne({ user: req.session.user.id });

        if (artist && (artist.artistLevel === 'Intermediate' || artist.artistLevel === 'Established')) {
          return next();
        }

        req.flash('error', 'You must be an Intermediate or Established artist to create concerts');
        return res.redirect('/learning');
      } catch (error) {
        console.error('Error in canCreateConcert middleware:', error);
        req.flash('error', 'An error occurred while checking your permissions');
        return res.redirect('/');
      }
    }

    req.flash('error', 'You must be an artist to access this page');
    res.redirect('/');
  },

  // Check if artist is at least Intermediate level
  isIntermediateArtist: async (req, res, next) => {
    if (req.session.user && req.session.user.role === 'admin') {
      return next();
    }

    if (req.session.user && req.session.user.role === 'artist') {
      try {
        const artist = await Artist.findOne({ user: req.session.user.id });

        if (artist && (artist.artistLevel === 'Intermediate' || artist.artistLevel === 'Established')) {
          return next();
        }

        req.flash('error', 'You must be an Intermediate or Established artist to access this feature');
        return res.redirect('/learning');
      } catch (error) {
        console.error('Error in isIntermediateArtist middleware:', error);
        req.flash('error', 'An error occurred while checking your permissions');
        return res.redirect('/');
      }
    }

    req.flash('error', 'You must be an artist to access this page');
    res.redirect('/');
  },

  // Check if artist is Established level
  isEstablishedArtist: async (req, res, next) => {
    if (req.session.user && req.session.user.role === 'admin') {
      return next();
    }

    if (req.session.user && req.session.user.role === 'artist') {
      try {
        const artist = await Artist.findOne({ user: req.session.user.id });

        if (artist && artist.artistLevel === 'Established') {
          return next();
        }

        req.flash('error', 'You must be an Established artist to access this feature');
        return res.redirect('/learning');
      } catch (error) {
        console.error('Error in isEstablishedArtist middleware:', error);
        req.flash('error', 'An error occurred while checking your permissions');
        return res.redirect('/');
      }
    }

    req.flash('error', 'You must be an artist to access this page');
    res.redirect('/');
  }
};