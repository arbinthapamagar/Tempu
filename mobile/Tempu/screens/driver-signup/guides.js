// Driver sign-up: the wizard steps, each document and how to shoot it.
// Doc types match backend/src/constants/documentTypes.js.

export const MAX_BYTES = 10 * 1024 * 1024; // matches the backend limit

const SELFIE_TIPS = ['Face the light', 'No cap or sunglasses', 'Whole face in the oval'];
const VEHICLE_TIPS = ['Whole vehicle in frame', 'Number plate readable', 'Shoot in daylight'];
const DOC_TIPS = ['All four corners in the frame', 'No glare or shadow', 'Text must be readable'];

// frame: face | vehicle | card | page. plate: draw the "plate here" mark.
export const DOCS = {
  profile_photo: {
    label: 'Your photo', hint: 'A clear selfie', required: true,
    frame: 'face', camera: 'front', pdf: false, tips: SELFIE_TIPS,
  },
  driving_license: {
    label: 'Licence — front', hint: 'Front of your driving licence', required: true,
    frame: 'card', pdf: false, tips: DOC_TIPS,
  },
  driving_license_back: {
    label: 'Licence — back', hint: 'Back of the card', required: false,
    frame: 'card', pdf: false, tips: DOC_TIPS,
  },
  bluebook: {
    label: 'Blue book', hint: 'Photo, or a PDF of all pages', required: true,
    frame: 'page', pdf: true, tips: ['Open to the owner and vehicle page', 'No glare or shadow', 'A PDF of all pages is best'],
  },
  insurance: {
    label: 'Insurance', hint: 'Vehicle insurance paper', required: false,
    frame: 'page', pdf: true, tips: DOC_TIPS,
  },
  vehicle_front: {
    label: 'Front', hint: 'Front plate visible', required: true,
    frame: 'vehicle', plate: true, pdf: false, tips: VEHICLE_TIPS,
  },
  vehicle_back: {
    label: 'Back', hint: 'Back plate visible', required: true,
    frame: 'vehicle', plate: true, pdf: false, tips: VEHICLE_TIPS,
  },
  vehicle_left: {
    label: 'Left side', hint: 'Full left side', required: true,
    frame: 'vehicle', pdf: false, tips: ['Whole side in frame', 'Both wheels visible', 'Shoot in daylight'],
  },
  vehicle_right: {
    label: 'Right side', hint: 'Full right side', required: true,
    frame: 'vehicle', pdf: false, tips: ['Whole side in frame', 'Both wheels visible', 'Shoot in daylight'],
  },
  citizenship: {
    label: 'Citizenship', hint: 'Citizenship card or national ID', required: true,
    frame: 'card', pdf: true, tips: DOC_TIPS,
  },
  police_clearance: {
    label: 'Police report', hint: 'Police clearance report', required: true,
    frame: 'page', pdf: true, tips: DOC_TIPS,
  },
};

// Same keys and order as the backend's verification sections.
export const STEPS = [
  { key: 'selfie', title: 'Your photo', sub: 'Riders see this photo when you pick them up.', docs: ['profile_photo'] },
  { key: 'vehicle', title: 'Vehicle details', sub: 'The vehicle you will drive with Tempu.', docs: [] },
  { key: 'licence', title: 'Driving licence', sub: 'Your licence number, expiry and a photo of the card.', docs: ['driving_license', 'driving_license_back'] },
  { key: 'bluebook', title: 'Blue book & insurance', sub: 'Your vehicle registration. Insurance is optional.', docs: ['bluebook', 'insurance'] },
  { key: 'photos', title: 'Vehicle photos', sub: 'One photo from each side.', docs: ['vehicle_front', 'vehicle_back', 'vehicle_left', 'vehicle_right'] },
  { key: 'identity', title: 'ID & police report', sub: 'Your citizenship and a police clearance report.', docs: ['citizenship', 'police_clearance'] },
];
