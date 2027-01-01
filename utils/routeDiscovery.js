const Page = require('../models/Page');

/**
 * Simple route definitions with direct key mapping
 */
const STATIC_ROUTES = {
  // Discover Menu
  discover: {
    home: { path: '/', name: 'Home', icon: 'bi-house-door' },
    about: { path: '/about', name: 'About Us', icon: 'bi-info-circle' },
    content: { path: '/content', name: 'Content Library', icon: 'bi-collection-play' },
    concerts: { path: '/concerts', name: 'Concerts', icon: 'bi-music-note-beamed' },
    daily_concerts: { path: '/daily-concerts', name: 'Daily Concerts', icon: 'bi-calendar-event' },
    artists: { path: '/artists', name: 'Artists', icon: 'bi-people' },
    learning: { path: '/learning', name: 'Learning', icon: 'bi-book' },
    job_portal: { path: '/users/job-portal', name: 'Job Portal', icon: 'bi-briefcase' },
    website_updates: { path: '/website-updates', name: 'Website Updates', icon: 'bi-megaphone' }
  },

  // Services Menu
  services: {
    team_requirement: { path: '/team-requirement', name: 'Team Requirement', icon: 'bi-people-fill' },
    find_my_artist: { path: '/find-my-artist', name: 'Find My Artist', icon: 'bi-search-heart' },
    subscriptions: { path: '/subscriptions', name: 'Subscriptions', icon: 'bi-star' }
  },

  // Shop Menu
  shop: {
    shop: { path: '/shop', name: 'Shop', icon: 'bi-bag' },
    my_orders: { path: '/orders/my-orders', name: 'My Orders', icon: 'bi-bag-check' }
  },

  // Help & Support Menu
  help: {
    contact: { path: '/contact', name: 'Contact Us', icon: 'bi-envelope' },
    terms_of_service: { path: '/terms-of-service', name: 'Terms of Service', icon: 'bi-file-text' },
    privacy_policy: { path: '/privacy-policy', name: 'Privacy Policy', icon: 'bi-shield-check' },
    refund_policy: { path: '/refund-policy', name: 'Refund Policy', icon: 'bi-arrow-return-left' },
    subscription_policy: { path: '/subscription-policy', name: 'Subscription Policy', icon: 'bi-file-earmark-text' },
    shopping_policy: { path: '/shopping-policy', name: 'Shopping Policy', icon: 'bi-cart-check' },
    document_id_policy: { path: '/document-id-policy', name: 'Document & ID Policy', icon: 'bi-card-text' },
    event_attending_policy: { path: '/event-attending-policy', name: 'Event Attending Policy', icon: 'bi-ticket-perforated' },
    temp_email_policy: { path: '/temp-email-policy', name: 'Temp Email Policy', icon: 'bi-envelope-exclamation' },
    account_reactivation: { path: '/account-reactivation', name: 'Account Reactivation', icon: 'bi-person-plus' },
    faq: { path: '/faq', name: 'FAQ', icon: 'bi-question-circle' },
    sitemap: { path: '/sitemap', name: 'Sitemap', icon: 'bi-diagram-3' }
  }
};

/**
 * Get all available routes with dynamic pages
 */
async function getAllRoutes() {
  try {
    const routes = {
      discover: { ...STATIC_ROUTES.discover },
      services: { ...STATIC_ROUTES.services },
      shop: { ...STATIC_ROUTES.shop },
      help: { ...STATIC_ROUTES.help }
    };

    // Add dynamic pages
    const dynamicPages = await Page.find({ status: 'published' }).sort({ order: 1, title: 1 });

    dynamicPages.forEach(page => {
      const key = `page_${page.slug}`;
      const route = {
        path: `/pages/${page.slug}`,
        name: page.title,
        icon: 'bi-file-text',
        isDynamic: true,
        pageId: page._id
      };

      // Add to appropriate category
      if (page.featured) {
        routes.discover[key] = route;
      } else {
        routes.help[key] = route;
      }
    });

    return routes;
  } catch (error) {
    console.error('Error getting routes:', error);
    return {
      discover: { ...STATIC_ROUTES.discover },
      services: { ...STATIC_ROUTES.services },
      shop: { ...STATIC_ROUTES.shop },
      help: { ...STATIC_ROUTES.help }
    };
  }
}

/**
 * Get menu configuration for admin interface
 */
async function getMenuConfiguration() {
  const routes = await getAllRoutes();

  return {
    discoverMenu: {
      name: 'Discover',
      icon: 'bi-compass',
      routes: routes.discover
    },
    servicesMenu: {
      name: 'Services',
      icon: 'bi-gear',
      routes: routes.services
    },
    shopMenu: {
      name: 'Shop',
      icon: 'bi-bag',
      routes: routes.shop
    },
    helpSupportMenu: {
      name: 'Help & Support',
      icon: 'bi-question-circle',
      routes: routes.help
    }
  };
}

/**
 * Get navbar-compatible menu settings
 */
function getNavbarMenuSettings(menuSettings) {
  try {
    // Direct mapping for navbar compatibility
    const navbarSettings = {
      discoverMenu: {
        enabled: menuSettings.discoverMenu?.enabled || false,
        items: {}
      },
      servicesMenu: {
        enabled: menuSettings.servicesMenu?.enabled || false,
        items: {}
      },
      shopMenu: {
        enabled: menuSettings.shopMenu?.enabled || false,
        items: {}
      },
      helpSupportMenu: {
        enabled: menuSettings.helpSupportMenu?.enabled || false,
        items: {}
      }
    };

    // Map discover menu items
    if (menuSettings.discoverMenu?.items) {
      const items = menuSettings.discoverMenu.items;
      navbarSettings.discoverMenu.items = {
        home: items.home || false,
        about: items.about || false,
        contentLibrary: items.content || false, // Map content -> contentLibrary
        concerts: items.concerts || false,
        dailyConcerts: items.daily_concerts || false, // Map daily_concerts -> dailyConcerts
        artists: items.artists || false,
        learning: items.learning || false,
        jobPortal: items.job_portal || false, // Map job_portal -> jobPortal
        websiteUpdates: items.website_updates !== false
      };
    }

    // Map services menu items
    if (menuSettings.servicesMenu?.items) {
      const items = menuSettings.servicesMenu.items;
      navbarSettings.servicesMenu.items = {
        teamRequirement: items.team_requirement || false, // Map team_requirement -> teamRequirement
        findMyArtist: items.find_my_artist || false, // Map find_my_artist -> findMyArtist
        subscriptions: items.subscriptions || false
      };
    }

    // Map shop menu items
    if (menuSettings.shopMenu?.items) {
      const items = menuSettings.shopMenu.items;
      navbarSettings.shopMenu.items = {
        shop: items.shop || false,
        myOrders: items.my_orders || false // Map my_orders -> myOrders
      };
    }

    // Map help menu items
    if (menuSettings.helpSupportMenu?.items) {
      const items = menuSettings.helpSupportMenu.items;
      navbarSettings.helpSupportMenu.items = {
        contact: items.contact || false,
        termsOfService: items.terms_of_service || false, // Map terms_of_service -> termsOfService
        privacyPolicy: items.privacy_policy || false, // Map privacy_policy -> privacyPolicy
        refundPolicy: items.refund_policy || false, // Map refund_policy -> refundPolicy
        subscriptionPolicy: items.subscription_policy || false, // Map subscription_policy -> subscriptionPolicy
        shoppingPolicy: items.shopping_policy || false, // Map shopping_policy -> shoppingPolicy
        documentIdPolicy: items.document_id_policy !== false,
        eventAttendingPolicy: items.event_attending_policy || false, // Map event_attending_policy -> eventAttendingPolicy
        tempEmailPolicy: items.temp_email_policy || false, // Map temp_email_policy -> tempEmailPolicy
        accountReactivation: items.account_reactivation || false, // Map account_reactivation -> accountReactivation
        faq: items.faq || false, // Map faq -> faq
        sitemap: items.sitemap !== false
      };
    }

    return navbarSettings;
  } catch (error) {
    console.error('Error processing navbar menu settings:', error);
    return menuSettings; // Return original if processing fails
  }
}

/**
 * Returns true when a public website path is disabled in Navigation Menu settings.
 * Never blocks dashboards, auth, APIs, or static assets.
 */
function isPublicPathDisabled(reqPath, rawMenuSettings) {
  if (!reqPath || !rawMenuSettings) return false;
  const p = String(reqPath).toLowerCase();

  // Never block dashboards, auth, APIs, or static files
  if (/^\/(admin|producer-dashboard|distributor-dashboard|cover-art-designer-dashboard|venue-dashboard|artist-distribution|auth|api|uploads|css|js|images|fonts|robots\.txt|sitemap\.xml|site\.webmanifest)\b/.test(p)) {
    return false;
  }
  if (/^\/artists\/(dashboard|manage-|edit-profile|cover-art-|beats|library|beat-purchases|messages|refunds|unblock|upgrade)/.test(p)) {
    return false;
  }
  if (/^\/concerts\/(create|edit-requests)/.test(p) || /^\/learning\/admin/.test(p) || /^\/subscriptions\/my-/.test(p)) {
    return false;
  }

  const isDisabled = (groupName, key, defaultEnabled = true) => {
    const group = rawMenuSettings[groupName];
    if (!group) return false;
    if (group.enabled === false) return true;
    if (!group.items) return false;
    if (group.items[key] === undefined) return !defaultEnabled;
    return group.items[key] === false;
  };

  if (p === '/about') return isDisabled('discoverMenu', 'about');
  if (p === '/content' || p.startsWith('/content/')) return isDisabled('discoverMenu', 'content');
  if (p === '/concerts' || p.startsWith('/concerts/')) return isDisabled('discoverMenu', 'concerts');
  if (p === '/daily-concerts' || p.startsWith('/daily-concerts/')) return isDisabled('discoverMenu', 'daily_concerts');
  if (p === '/artists' || p.startsWith('/artists/')) return isDisabled('discoverMenu', 'artists');
  if (p === '/learning' || p.startsWith('/learning/')) return isDisabled('discoverMenu', 'learning');
  if (p === '/users/job-portal') return isDisabled('discoverMenu', 'job_portal');
  if (p === '/website-updates' || p.startsWith('/website-updates/')) return isDisabled('discoverMenu', 'website_updates', true);

  if (p === '/team-requirement' || p.startsWith('/team-requirement/')) return isDisabled('servicesMenu', 'team_requirement');
  if (p === '/find-my-artist' || p.startsWith('/find-my-artist/')) return isDisabled('servicesMenu', 'find_my_artist');
  if (p === '/subscriptions' || p.startsWith('/subscriptions/')) return isDisabled('servicesMenu', 'subscriptions');

  if (p === '/shop' || p.startsWith('/shop/')) return isDisabled('shopMenu', 'shop');
  if (p === '/orders/my-orders') return isDisabled('shopMenu', 'my_orders');

  if (p === '/contact') return isDisabled('helpSupportMenu', 'contact');
  if (p === '/terms-of-service') return isDisabled('helpSupportMenu', 'terms_of_service');
  if (p === '/privacy-policy') return isDisabled('helpSupportMenu', 'privacy_policy');
  if (p === '/refund-policy') return isDisabled('helpSupportMenu', 'refund_policy');
  if (p === '/subscription-policy') return isDisabled('helpSupportMenu', 'subscription_policy');
  if (p === '/shopping-policy') return isDisabled('helpSupportMenu', 'shopping_policy');
  if (p === '/document-id-policy') return isDisabled('helpSupportMenu', 'document_id_policy', true);
  if (p === '/event-attending-policy') return isDisabled('helpSupportMenu', 'event_attending_policy');
  if (p === '/temp-email-policy') return isDisabled('helpSupportMenu', 'temp_email_policy');
  if (p === '/account-reactivation') return isDisabled('helpSupportMenu', 'account_reactivation');
  if (p === '/faq') return isDisabled('helpSupportMenu', 'faq');
  if (p === '/sitemap') return isDisabled('helpSupportMenu', 'sitemap', true);

  return false;
}

module.exports = {
  getAllRoutes,
  getMenuConfiguration,
  getNavbarMenuSettings,
  isPublicPathDisabled,
  STATIC_ROUTES
};
