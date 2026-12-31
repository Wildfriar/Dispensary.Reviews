/* City Guide and Trail maps: use the same standard map pin as the listing pages
   for individual places, and show the place name when the pointer hovers a pin.
   Loaded right after leaflet.js by the build (scripts/build.js); pages are unchanged.
   Larger teal district/zone pins are left as they are so the two kinds stay distinct. */
(function () {
  if (typeof L === 'undefined' || L.__drPins) return;
  L.__drPins = true;
  try { L.Icon.Default.prototype.options.imagePath = '/vendor/leaflet/images/'; } catch (e) {}

  function isDistrictPin(icon) {
    var o = (icon && icon.options) || {};
    var w = o.iconSize ? (o.iconSize[0] || o.iconSize.x || 0) : 0;
    // Teal marks districts and zones, whatever size (or older teal shade) a page uses.
    return w >= 28 || /#(026873|145858|0f3b2e|1aa39b)/i.test(typeof o.html === 'string' ? o.html : '');
  }

  // Swap the small custom place pins for the standard pin used on listing pages.
  L.Marker.addInitHook(function () {
    var icon = this.options.icon;
    if (icon instanceof L.DivIcon && !isDistrictPin(icon)) {
      this.options.icon = new L.Icon.Default();
    }
  });

  function labelFrom(content) {
    var html = typeof content === 'string' ? content : (content && content.innerHTML) || '';
    if (!html) return '';
    var box = document.createElement('div');
    box.innerHTML = html;
    var head = box.querySelector('b,strong,h3,h4,a');
    var text = (head ? head.textContent : box.textContent) || '';
    text = text.replace(/\s+/g, ' ').trim();
    return text.length > 70 ? text.slice(0, 67) + '…' : text;
  }

  // Every pin that has a popup also gets a hover label with the place name.
  var bindPopup = L.Layer.prototype.bindPopup;
  L.Layer.prototype.bindPopup = function (content) {
    var out = bindPopup.apply(this, arguments);
    try {
      if ((this instanceof L.Marker || this instanceof L.CircleMarker) && !this.getTooltip()) {
        var label = labelFrom(typeof content === 'function' ? '' : content);
        var ic = this.options && this.options.icon, off = [0, 0];
        if (ic instanceof L.DivIcon) { var an = ic.options.iconAnchor; off = [0, -((an && (an[1] || an.y)) || 0)]; }
        if (label) this.bindTooltip(label, { direction: 'top', offset: off, opacity: 0.95, className: 'dr-pin-tip' });
      }
    } catch (e) {}
    return out;
  };

  var css = document.createElement('style');
  css.textContent = '.dr-pin-tip{font:600 13px/1.3 Inter,system-ui,sans-serif;color:#012A4A;padding:5px 9px;border-radius:6px}';
  document.head.appendChild(css);
})();
