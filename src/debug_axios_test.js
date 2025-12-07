import axios from 'axios';
import https from 'https';
import dns from 'dns';

axios.get('https://gamma-api.polymarket.com/events')
  .then(response => {
    console.log(response.data);
  })
  .catch(error => {
    // 💡 This is the crucial step!
    console.error('Axios Error:', error.message);
    
    if (error.response) {
      // The request was made and the server responded with a status code
      // that falls out of the range of 2xx
      console.error('Status Code:', error.response.status); // e.g., 401, 404, 429
      console.error('Error Data:', error.response.data);   // Server's error message
    } else if (error.request) {
      // The request was made but no response was received (e.g., Network Error, Timeout)
      console.error('No Response Received:', error.request);
    } else {
      // Something happened in setting up the request that triggered an Error
      console.error('Request Setup Error:', error.config);
    }
  });