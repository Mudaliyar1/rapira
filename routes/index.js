const express = require('express');
const router = express.Router();
const http = require('http');
const https = require('https');
const path = require('path');
const Concert = require('../models/Concert');
const Artist = require('../models/Artist');
const Content = require('../models/Content');
const Page = require('../models/Page');
const ArtistPost = require('../models/ArtistPost');
const { sendTestEmail, sendConcertSubmissionEmail } = require('../utils/emailService');
const Media = require('../models/Media');
const { deleteMedia } = require('../utils/mediaService');
const { extractYoutubeId, isYoutubeVideoAvailable } = require('../utils/youtube');

const POLICY_LAST_UPDATED = '12 Apr 2026';

const getViewsDisplay = (item) => {
  const fake = String(item?.fakeViewsLabel || '').trim();
  if (fake) return fake;
  return String(item?.views || 0);
};

const getLikesDisplay = (item) => {
  const fake = String(item?.fakeLikesLabel || '').trim();
  if (fake) return fake;
  return String(item?.likesCount || (Array.isArray(item?.likes) ? item.likes.length : 0));
};

const sanitizeFilename = (value) => {
  const safe = String(value || 'download')
    .trim()
    .replace(/[^a-z0-9\-_]+/gi, '_')
    .replace(/^_+|_+$/g, '');
  return safe || 'download';
};

const getExtensionFromUrl = (mediaUrl) => {
  try {
    const parsedUrl = new URL(mediaUrl);
    const ext = path.extname(parsedUrl.pathname || '');
    return ext || '';
  } catch (error) {
    return '';
  }
};

const streamRemoteFile = (mediaUrl, res) => {
  const parsedUrl = new URL(mediaUrl);
  const client = parsedUrl.protocol === 'http:' ? http : https;

  const request = client.get(parsedUrl, (remoteRes) => {
    if (remoteRes.statusCode >= 300 && remoteRes.statusCode < 400 && remoteRes.headers.location) {
      return streamRemoteFile(remoteRes.headers.location, res);
    }

    if (remoteRes.statusCode !== 200) {
      res.status(502).send('Unable to download file');
      remoteRes.resume();
      return;
    }

    if (remoteRes.headers['content-type']) {
      res.setHeader('Content-Type', remoteRes.headers['content-type']);
    }

    remoteRes.pipe(res);
  });

  request.on('error', () => {
    if (!res.headersSent) {
      res.status(502).send('Unable to download file');
    } else {
      res.end();
    }
  });
};

// Home page
router.get('/', async (req, res) => {
  try {
    // Get upcoming concerts - limit to 3
    const upcomingConcerts = await Concert.find({
      status: 'approved',
      date: { $gte: new Date() }
    })
      .sort({ date: 1 })
      .limit(3)
      .populate({
        path: 'artist',
        populate: { path: 'user', select: 'name profileImage' }
      })
      .populate('venue', 'name address city');

    // Get featured artists - limit to 4
    const featuredArtists = await Artist.find({ featuredArtist: true })
      .limit(4)
      .populate('user', 'name profileImage');

    // Get latest content - limit to 4
    const latestContent = await Content.find()
      .sort({ createdAt: -1 })
      .limit(4)
      .populate({
        path: 'artist',
        populate: { path: 'user', select: 'name' }
      });

    // Get featured products - limit to 4
    const Product = require('../models/Product');
    const featuredProducts = await Product.find({
      isActive: true,
      isFeatured: true
    })
      .sort({ totalSales: -1, createdAt: -1 })
      .limit(4)
      .lean();

    // Get 6 random reels for homepage attraction
    const homeReels = await ArtistPost.aggregate([
      {
        $match: {
          isActive: true,
          isApproved: true,
          'media.mediaType': { $in: ['video', 'audio'] }
        }
      },
      { $sample: { size: 6 } },
      {
        $lookup: {
          from: 'artists',
          localField: 'artist',
          foreignField: '_id',
          as: 'artistData'
        }
      },
      { $unwind: '$artistData' },
      {
        $lookup: {
          from: 'users',
          localField: 'artistData.user',
          foreignField: '_id',
          as: 'artistUser'
        }
      },
      { $unwind: { path: '$artistUser', preserveNullAndEmptyArrays: true } }
    ]);

    const formattedReels = homeReels.map(reel => ({
      _id: reel._id,
      media: reel.media,
      caption: reel.caption || '',
      likesCount: reel.likesCount || (reel.likes ? reel.likes.length : 0),
      commentsCount: reel.comments ? reel.comments.length : 0,
      artist: {
        _id: reel.artistData ? reel.artistData._id : '',
        stageName: reel.artistData ? reel.artistData.stageName : 'Artist',
        verified: reel.artistData ? (reel.artistData.verified || false) : false,
        profileImage: reel.artistUser ? reel.artistUser.profileImage : '/images/default-profile.svg'
      }
    }));

    // Get current user data
    const currentUser = req.session.user || null;

    res.render('index', {
      upcomingConcerts,
      featuredArtists,
      latestContent,
      featuredProducts,
      homeReels: formattedReels,
      user: currentUser
    });
  } catch (error) {
    console.error('Home page error:', error);
    req.flash('error', 'Something went wrong');
    res.status(500).render('error/500');
  }
});

// About page
router.get('/about', async (req, res) => {
  try {
    const currentUser = req.session.user || null;

    // Import TeamMember model
    const TeamMember = require('../models/TeamMember');

    // Get active team members ordered by display order
    const teamMembers = await TeamMember.find({ isActive: true }).sort({ order: 1, createdAt: 1 });

    res.render('about', {
      currentUser,
      teamMembers,
      path: '/about',
      title: 'About Us - Rapira',
      description: 'Learn about Rapira, the ultimate platform for Indian rap artists and fans to connect, discover, and experience the best of hip-hop culture.'
    });
  } catch (error) {
    console.error('Error loading about page:', error);
    const currentUser = req.session.user || null;
    res.render('about', {
      currentUser,
      teamMembers: [],
      path: '/about',
      title: 'About Us - Rapira',
      description: 'Learn about Rapira, the ultimate platform for Indian rap artists and fans to connect, discover, and experience the best of hip-hop culture.'
    });
  }
});

// Contact page
router.get('/contact', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('contact', {
    currentUser,
    path: '/contact',
    title: 'Contact Us - Rapira',
    description: 'Get in touch with the Rapira team for any questions, feedback, or support.'
  });
});

// Contact form submission
router.post('/contact/submit', async (req, res) => {
  try {
    const { name, email, subject, message } = req.body;

    // Validate input
    if (!name || !email || !subject || !message) {
      req.flash('error', 'All fields are required');
      return res.redirect('/contact');
    }

    // Basic email validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      req.flash('error', 'Please enter a valid email address');
      return res.redirect('/contact');
    }

    // Import Contact model
    const Contact = require('../models/Contact');

    // Save to database
    const newContact = new Contact({
      name,
      email,
      subject,
      message
    });

    await newContact.save();

    // Log the submission for debugging
    console.log('Contact form submission saved:', { name, email, subject });

    // Flash a success message
    req.flash('success', 'Thank you for your message! We will get back to you soon.');

    // Redirect back to the contact page
    res.redirect('/contact');
  } catch (error) {
    console.error('Error saving contact form submission:', error);
    req.flash('error', 'There was an error submitting your message. Please try again later.');
    res.redirect('/contact');
  }
});

// Privacy policy
router.get('/privacy-policy', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('privacy-policy', {
    currentUser,
    path: '/privacy-policy',
    title: 'Privacy Policy - Rapira',
    description: 'Rapira privacy policy details how we collect, use, and protect your personal information.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Terms of service
router.get('/terms-of-service', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('terms-of-service', {
    currentUser,
    path: '/terms-of-service',
    title: 'Terms of Service - Rapira',
    description: 'Rapira terms of service outline the rules and guidelines for using our platform.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Refund policy
router.get('/refund-policy', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('refund-policy', {
    currentUser,
    path: '/refund-policy',
    title: 'Refund Policy - Rapira',
    description: 'Rapira refund policy details our procedures for ticket refunds and cancellations.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Subscription policy
router.get('/subscription-policy', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('subscription-policy', {
    currentUser,
    path: '/subscription-policy',
    title: 'Subscription Policy - Rapira',
    description: 'Rapira subscription policy outlines the terms and conditions for our subscription services.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Shopping policy
router.get('/shopping-policy', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('shopping-policy', {
    currentUser,
    path: '/shopping-policy',
    title: 'Shopping Policy - Rapira',
    description: 'RAPIRA shopping policy covers merchandise purchases, returns, exchanges, shipping, and customer support.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Document and ID protection policy
router.get('/document-id-policy', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('document-id-policy', {
    currentUser,
    path: '/document-id-policy',
    title: 'Document and ID Protection Policy - Rapira',
    description: 'Rapira document and ID protection policy explains how we collect, store, and protect uploaded identity documents and ID numbers.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Event attending policy
router.get('/event-attending-policy', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('event-attending-policy', {
    currentUser,
    path: '/event-attending-policy',
    title: 'Event Attending Policy - Rapira',
    description: 'Rapira event attending policy outlines the rules and conditions applicable to attendees of events and concerts.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Temporary email policy
router.get('/temp-email-policy', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('temp-email-policy', {
    currentUser,
    path: '/temp-email-policy',
    title: 'Temporary Email Policy - Rapira',
    description: 'Rapira temporary email policy explains why disposable emails are not allowed and what types of email addresses are acceptable.',
    lastUpdatedDate: POLICY_LAST_UPDATED
  });
});

// Account reactivation
router.get('/account-reactivation', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('users/account-reactivation', {
    currentUser,
    path: '/account-reactivation',
    title: 'Account Reactivation - Rapira',
    description: 'Reactivate your deleted account on Rapira.'
  });
});

// FAQ page
router.get('/faq', (req, res) => {
  const currentUser = req.session.user || null;
  res.render('faq', {
    currentUser,
    path: '/faq',
    title: 'Frequently Asked Questions - Rapira',
    description: 'Find answers to common questions about Rapira, our services, and how to use our platform.'
  });
});

// Content library page
router.get('/content', async (req, res) => {
  try {
    const { mediaType = '', artist = '', sort = 'latest' } = req.query;

    // --- Build Filters ---
    const contentFilter = {};
    const postFilter = { isActive: true, isApproved: true };

    if (artist) {
      contentFilter.artist = artist;
      postFilter.artist = artist;
    }

    // --- Fetch Artists for Sidebar ---
    const [artistsWithContent, artistsWithPosts] = await Promise.all([
      Content.distinct('artist'),
      ArtistPost.find({ isActive: true, isApproved: true }).distinct('artist')
    ]);
    const allArtistIds = [...new Set([...artistsWithContent, ...artistsWithPosts])];
    const artists = await Artist.find({ _id: { $in: allArtistIds } })
      .populate('user', 'name')
      .sort({ 'user.name': 1 });
    const validArtists = artists.filter(a => a.user);

    // --- Query Both Collections ---
    const [rawContent, rawPosts] = await Promise.all([
      Content.find(contentFilter).populate({ path: 'artist', populate: { path: 'user', select: 'name' } }).lean(),
      ArtistPost.find(postFilter).populate({ path: 'artist', populate: { path: 'user', select: 'name' } }).lean()
    ]);

    const cleanedContent = [];
    for (const item of rawContent) {
      const isYoutubeContent = item.isYoutubeLink || item.youtubeId || /(?:youtube\.com|youtu\.be)/i.test(String(item.fileUrl || ''));
      if (isYoutubeContent) {
        const youtubeId = item.youtubeId || extractYoutubeId(item.fileUrl);
        const available = await isYoutubeVideoAvailable(youtubeId || item.fileUrl);
        if (!available) {
          try {
            if (item.thumbnailMedia) {
              const thumbnailMedia = await Media.findById(item.thumbnailMedia);
              if (thumbnailMedia) await deleteMedia(thumbnailMedia);
            }
            if (item.fileMedia) {
              const fileMedia = await Media.findById(item.fileMedia);
              if (fileMedia) await deleteMedia(fileMedia);
            }
          } catch (cleanupError) {
            console.error('Failed to cleanup deleted YouTube content from library:', cleanupError.message);
          }

          await Content.deleteOne({ _id: item._id });
          continue;
        }
      }

      cleanedContent.push(item);
    }

    // --- Standardize Data Formats ---
    let unifiedList = [
      ...cleanedContent.map(item => {
        const ytId = item.isYoutubeLink ? item.youtubeId : extractYoutubeId(item.fileUrl);
        return {
          _id: item._id,
          title: item.title,
          description: item.description,
          artist: item.artist,
          createdAt: item.createdAt,
          views: item.views || 0,
          viewsDisplay: String(item.views || 0),
          likesCount: item.likes || 0,
          media: {
            url: item.fileUrl,
            mediaType: item.type === 'song' ? 'audio' : 'video',
            thumbnailUrl: item.thumbnailUrl || ''
          },
          isYoutube: !!ytId || item.isYoutubeLink,
          youtubeId: ytId || item.youtubeId,
          youtubeThumbnail: ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : (item.thumbnailUrl || null),
          sourceModel: 'Content'
        };
      }),
      ...rawPosts.map(post => {
        const ytId = extractYoutubeId(post.media?.url);
        return {
          ...post,
          title: post.title || post.caption || 'Artist Post',
          viewsDisplay: getViewsDisplay(post),
          likesDisplay: getLikesDisplay(post),
          likesCount: post.likesCount || (post.likes ? post.likes.length : 0),
          isYoutube: !!ytId,
          youtubeId: ytId,
          youtubeThumbnail: ytId ? `https://img.youtube.com/vi/${ytId}/hqdefault.jpg` : null,
          sourceModel: 'ArtistPost'
        };
      })
    ];

    // --- Apply Media Type Filtering on Unified List ---
    if (mediaType) {
      unifiedList = unifiedList.filter(item => {
        if (mediaType === 'youtube_video') return item.isYoutube && item.media.mediaType === 'video';
        if (mediaType === 'youtube_audio') return item.isYoutube && item.media.mediaType === 'audio';
        return item.media.mediaType === mediaType;
      });
    }

    // --- Apply Sorting ---
    unifiedList.sort((a, b) => {
      if (sort === 'oldest') return new Date(a.createdAt) - new Date(b.createdAt);
      if (sort === 'popular') return (b.views + b.likesCount) - (a.views + a.likesCount);
      return new Date(b.createdAt) - new Date(a.createdAt); // latest
    });

    // --- Pagination ---
    const page = parseInt(req.query.page) || 1;
    const limit = 12;
    const skip = (page - 1) * limit;
    const paginatedList = unifiedList.slice(skip, skip + limit);
    const totalPages = Math.ceil(unifiedList.length / limit);

    // --- Statistics ---
    const stats = {
      total: unifiedList.length,
      images: unifiedList.filter(i => i.media.mediaType === 'image').length,
      videos: unifiedList.filter(i => i.media.mediaType === 'video' && !i.isYoutube).length,
      audio: unifiedList.filter(i => i.media.mediaType === 'audio' && !i.isYoutube).length,
      youtubeVideos: unifiedList.filter(i => i.media.mediaType === 'video' && i.isYoutube).length,
      youtubeAudios: unifiedList.filter(i => i.media.mediaType === 'audio' && i.isYoutube).length,
      filtered: unifiedList.length
    };

    res.render('content-library', {
      posts: paginatedList,
      artists: validArtists,
      currentFilters: {
        mediaType: mediaType || '',
        artist: artist || '',
        sort: sort || 'latest'
      },
      pagination: {
        page,
        totalPages,
        hasNext: page < totalPages,
        hasPrev: page > 1
      },
      stats
    });
  } catch (error) {
    console.error('Content library error:', error);
    req.flash('error', 'Failed to load content library');
    res.redirect('/');
  }
});

router.get('/content/download', async (req, res) => {
  try {
    const { sourceModel, id } = req.query;

    if (!sourceModel || !id) {
      return res.status(400).send('Missing download parameters');
    }

    let item = null;
    if (sourceModel === 'Content') {
      item = await Content.findById(id).lean();
    } else if (sourceModel === 'ArtistPost') {
      item = await ArtistPost.findById(id).lean();
    }

    if (!item) {
      return res.status(404).send('Content not found');
    }

    const mediaUrl = sourceModel === 'Content'
      ? item.fileUrl
      : item.media && item.media.url;

    if (!mediaUrl) {
      return res.status(404).send('Media not available for download');
    }

    if (String(mediaUrl).includes('youtube.com') || String(mediaUrl).includes('youtu.be')) {
      return res.status(400).send('YouTube media cannot be downloaded from here');
    }

    const baseName = sourceModel === 'Content'
      ? item.title
      : (item.title || item.caption || 'artist-post');
    const fileName = `${sanitizeFilename(baseName)}${getExtensionFromUrl(mediaUrl) || ''}`;

    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    return streamRemoteFile(mediaUrl, res);
  } catch (error) {
    console.error('Content download error:', error);
    if (!res.headersSent) {
      res.status(500).send('Failed to download file');
    }
  }
});



// Dynamic pages
router.get('/page/:slug', async (req, res) => {
  try {
    const page = await Page.findOne({ slug: req.params.slug, published: true });

    if (!page) {
      return res.status(404).render('error/404');
    }

    // Pass currentUser to the template
    const currentUser = req.session.user || null;

    res.render('page', { page, currentUser });
  } catch (error) {
    console.error('Page view error:', error);
    res.status(500).render('error/500');
  }
});

// Email test page
router.get('/email-test', (req, res) => {
  res.render('email-test');
});

// Test concert submission email route
router.get('/test-concert-email', async (req, res) => {
  try {
    const { email, name } = req.query;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email address is required' });
    }

    // Create a mock artist and concert
    const mockArtist = {
      email: email,
      name: name || email.split('@')[0]
    };

    const mockConcert = {
      title: 'Test Concert',
      date: new Date(),
      venue: 'Test Venue',
      city: 'Test City',
      description: 'This is a test concert for email verification'
    };

    console.log('Sending test concert submission email to:', email);
    const result = await sendConcertSubmissionEmail(mockArtist, mockConcert);

    if (result.success) {
      return res.json({
        success: true,
        message: `Concert submission test email sent successfully to ${email}. Please check your inbox (and spam folder).`,
        data: result.data
      });
    } else {
      console.error('Concert submission test email error details:', result.details);
      return res.status(500).json({
        success: false,
        message: `Failed to send concert submission test email: ${result.error}`,
        details: result.details
      });
    }
  } catch (error) {
    console.error('Concert submission test email error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send concert submission test email', error: error.message });
  }
});

// Public test email route (for development only)
router.get('/test-email', async (req, res) => {
  try {
    const { email } = req.query;

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email address is required' });
    }

    console.log('Sending public test email to:', email);
    const result = await sendTestEmail(email);

    if (result.success) {
      return res.json({
        success: true,
        message: `Test email sent successfully to ${email}. Please check your inbox (and spam folder).`,
        data: result.data
      });
    } else {
      console.error('Public test email error details:', result.details);
      return res.status(500).json({
        success: false,
        message: `Failed to send test email: ${result.error}`,
        details: result.details
      });
    }
  } catch (error) {
    console.error('Public test email error:', error);
    return res.status(500).json({ success: false, message: 'Failed to send test email', error: error.message });
  }
});

// Dynamic robots.txt (uses BASE_URL or live request host)
router.get('/robots.txt', (req, res) => {
  const baseUrl = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
  const content = [
    'User-agent: *',
    'Allow: /',
    '',
    '# Admin Dashboard',
    'Disallow: /admin/',
    'Disallow: /admin',
    'Disallow: /artist-applications/admin',
    'Disallow: /producer-applications/admin',
    'Disallow: /distributor-applications/admin',
    'Disallow: /cover-art-designer-applications/admin',
    '',
    '# Artist Dashboard',
    'Disallow: /artists/dashboard',
    'Disallow: /artists/manage-',
    'Disallow: /artists/edit-profile',
    'Disallow: /artists/cover-art-',
    'Disallow: /artists/beats',
    'Disallow: /artists/library',
    'Disallow: /artists/beat-purchases',
    'Disallow: /artists/messages',
    'Disallow: /artists/refunds',
    'Disallow: /artists/unblock',
    'Disallow: /artists/upgrade',
    'Disallow: /artist-distribution/',
    'Disallow: /artist-distribution',
    'Disallow: /concerts/create',
    'Disallow: /concerts/edit-requests',
    '',
    '# Producer Dashboard',
    'Disallow: /producer-dashboard/',
    'Disallow: /producer-dashboard',
    '',
    '# Distributor Dashboard',
    'Disallow: /distributor-dashboard/',
    'Disallow: /distributor-dashboard',
    '',
    '# Cover Art Designer Dashboard',
    'Disallow: /cover-art-designer-dashboard/',
    'Disallow: /cover-art-designer-dashboard',
    '',
    '# Venue Dashboard',
    'Disallow: /venue-dashboard/',
    'Disallow: /venue-dashboard',
    '',
    `Sitemap: ${baseUrl}/sitemap.xml`
  ].join('\n');

  res.type('text/plain');
  res.send(content);
});

// Human-readable HTML Sitemap page
router.get('/sitemap', async (req, res) => {
  try {
    const { isPublicPathDisabled } = require('../utils/routeDiscovery');
    const rawMenu = res.locals.websiteSettings ? res.locals.websiteSettings.menuSettings : null;
    const isAllowed = (p) => !isPublicPathDisabled(p, rawMenu);

    const [concerts, artists, products] = await Promise.all([
      isAllowed('/concerts') ? Concert.find({ status: 'approved' }).select('_id title date city').sort({ date: -1 }).limit(100).lean().catch(() => []) : [],
      isAllowed('/artists') ? Artist.find({}).select('_id stageName genre').sort({ stageName: 1 }).limit(100).lean().catch(() => []) : [],
      isAllowed('/shop') ? require('../models/Product').find({ isActive: { $ne: false } }).select('_id name category').sort({ createdAt: -1 }).limit(100).lean().catch(() => []) : []
    ]);

    res.render('sitemap', {
      title: 'Sitemap - Rapira',
      description: 'Browse all pages, concerts, artists, shop products, and policies on Rapira.',
      path: '/sitemap',
      concerts,
      artists,
      products,
      isAllowed,
      currentUser: req.session.user || null
    });
  } catch (error) {
    console.error('HTML sitemap error:', error);
    req.flash('error', 'Unable to load sitemap.');
    res.redirect('/');
  }
});

// Dynamic XML Sitemap for SEO
router.get('/sitemap.xml', async (req, res) => {
  try {
    const baseUrl = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    const escapeXml = (str) => String(str || '').replace(/[<>&'"]/g, (c) => ({
      '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;'
    }[c]));

    const staticPages = [
      { loc: '/', changefreq: 'daily', priority: '1.0' },
      { loc: '/concerts', changefreq: 'daily', priority: '0.9' },
      { loc: '/artists', changefreq: 'daily', priority: '0.9' },
      { loc: '/shop', changefreq: 'daily', priority: '0.8' },
      { loc: '/content', changefreq: 'daily', priority: '0.8' },
      { loc: '/about', changefreq: 'monthly', priority: '0.6' },
      { loc: '/contact', changefreq: 'monthly', priority: '0.6' },
      { loc: '/sitemap', changefreq: 'weekly', priority: '0.6' },
      { loc: '/faq', changefreq: 'monthly', priority: '0.5' },
      { loc: '/privacy-policy', changefreq: 'yearly', priority: '0.3' },
      { loc: '/terms-of-service', changefreq: 'yearly', priority: '0.3' },
      { loc: '/refund-policy', changefreq: 'yearly', priority: '0.3' },
      { loc: '/subscription-policy', changefreq: 'yearly', priority: '0.3' },
      { loc: '/shopping-policy', changefreq: 'yearly', priority: '0.3' },
      { loc: '/document-id-policy', changefreq: 'yearly', priority: '0.3' },
      { loc: '/event-attending-policy', changefreq: 'yearly', priority: '0.3' }
    ];

    const [concerts, artists, products] = await Promise.all([
      Concert.find({ status: 'approved' }).select('_id updatedAt createdAt').sort({ updatedAt: -1 }).limit(500).lean().catch(() => []),
      Artist.find({}).select('_id updatedAt createdAt').sort({ updatedAt: -1 }).limit(500).lean().catch(() => []),
      require('../models/Product').find({ isActive: { $ne: false } }).select('_id updatedAt createdAt').sort({ updatedAt: -1 }).limit(500).lean().catch(() => [])
    ]);

    const { isPublicPathDisabled } = require('../utils/routeDiscovery');
    const rawMenu = res.locals.websiteSettings ? res.locals.websiteSettings.menuSettings : null;
    const urls = [...staticPages];
    concerts.forEach(c => urls.push({
      loc: `/concerts/${c._id}`,
      lastmod: new Date(c.updatedAt || c.createdAt || Date.now()).toISOString(),
      changefreq: 'weekly',
      priority: '0.8'
    }));
    artists.forEach(a => urls.push({
      loc: `/artists/${a._id}`,
      lastmod: new Date(a.updatedAt || a.createdAt || Date.now()).toISOString(),
      changefreq: 'weekly',
      priority: '0.7'
    }));
    products.forEach(p => urls.push({
      loc: `/shop/product/${p._id}`,
      lastmod: new Date(p.updatedAt || p.createdAt || Date.now()).toISOString(),
      changefreq: 'weekly',
      priority: '0.7'
    }));

    const visibleUrls = urls.filter(u => !isPublicPathDisabled(u.loc, rawMenu));
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${visibleUrls.map(u => `  <url>\n    <loc>${escapeXml(baseUrl + u.loc)}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ''}\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`).join('\n')}\n</urlset>`;

    res.header('Content-Type', 'application/xml; charset=utf-8');
    res.header('Cache-Control', 'public, max-age=3600');
    res.send(xml);
  } catch (error) {
    console.error('Sitemap generation error:', error);
    res.status(500).send('Error generating sitemap');
  }
});

module.exports = router;